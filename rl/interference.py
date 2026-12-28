"""Offline triangle intersection screen on the v7 visual meshes."""

import argparse
from collections import Counter

import fcl

from stride import Biped, Simulator, mj, np


class Screen:
    def __init__(self):
        self.env = Biped()
        m = self.env.m
        self.objects = {}
        for g, mid in enumerate(m.geom_dataid):
            if mid < 0:
                continue
            a, b = m.mesh_vertadr[mid], m.mesh_faceadr[mid]
            obj = fcl.BVHModel()
            obj.beginModel()
            obj.addSubModel(
                m.mesh_vert[a : a + m.mesh_vertnum[mid]].astype(float),
                m.mesh_face[b : b + m.mesh_facenum[mid]],
            )
            obj.endModel()
            self.objects[g] = fcl.CollisionObject(obj)
        self.pairs = [
            (i, j)
            for i in self.objects
            for j in self.objects
            if i < j and m.geom_bodyid[i] != m.geom_bodyid[j]
        ]
        self.request = fcl.CollisionRequest()

    def check(self, q):
        m, d = self.env.m, self.env.d
        d.qpos[:] = q
        mj.mj_forward(m, d)
        for i, o in self.objects.items():
            o.setTransform(fcl.Transform(d.geom_xmat[i].reshape(3, 3), d.geom_xpos[i]))
        return {
            (i, j)
            for i, j in self.pairs
            if fcl.collide(
                self.objects[i], self.objects[j], self.request, fcl.CollisionResult()
            )
        }


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("paths", nargs="*")
    ap.add_argument("--motor", type=float, default=315)
    args = ap.parse_args()
    screen = Screen()
    q = screen.env.start.copy()
    rest = screen.check(q)
    print("Already intersecting in initial stance", sorted(rest))
    for path in args.paths:
        z = Simulator(args.motor)(np.load(path), 500)
        hits = Counter(
            pair for pose in z[:, 22:37] for pair in screen.check(pose) - rest
        )
        print(path, len(z), hits)
    if not args.paths:
        for i in range(4):
            hits = {}
            for angle in range(-50, 61):
                pose = q.copy()
                pose[[7 + i, 11 + i]] = np.radians(angle)
                for pair in screen.check(pose) - rest:
                    hits.setdefault(pair, []).append(angle)
            print(i, [(pair, min(vals), max(vals)) for pair, vals in hits.items()])
