"""Evaluate a saved actor, optionally export and replay it through ONNX Runtime."""
import argparse
from contextlib import nullcontext
import json
from pathlib import Path

import numpy as np

from train import FLASH, evaluate
from biped import ACTOR, LEGACY_ACTOR, Biped


def load(checkpoint, export):
    import torch
    from omegaconf import OmegaConf
    from flash_rl.agents.flashSAC.network import FlashSACActor

    state = torch.load(checkpoint / "actor.pt", map_location="cpu", weights_only=True)
    weights = state["network_state_dict"]
    inputs = weights["embedder.norm.weight"].numel()
    if inputs not in (LEGACY_ACTOR, ACTOR):
        raise ValueError(f"Unknown actor with {inputs} inputs")

    class Policy(torch.nn.Module):
        def __init__(self):
            super().__init__()
            cfg = OmegaConf.load(FLASH / "configs/agent/flashSAC.yaml")
            self.actor = FlashSACActor(cfg.actor_num_blocks, inputs, cfg.actor_hidden_dim, 8)
            self.actor.load_state_dict(weights)

        def forward(self, x):
            return self.actor.get_mean_and_std(x, training=False)[0].tanh()

    torch.set_num_threads(1)
    model = Policy().eval()

    @torch.no_grad()
    def policy(x):
        return model(torch.from_numpy(x)).numpy()

    if export:
        torch.onnx.export(model, torch.zeros(1, inputs), export, dynamo=True, external_data=False,
                          input_names=["obs"], output_names=["action"], opset_version=23)
        run = onnx_policy(export)
        rng = np.random.default_rng(0)
        for _ in range(16):
            x = rng.standard_normal((1, inputs)).astype("f")
            np.testing.assert_allclose(policy(x), run(x), atol=1e-5)
        print(f"Verified {export}")
    policy.actor_size = inputs
    return policy


def onnx_policy(path):
    import onnxruntime as ort
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    def policy(x):
        return session.run(None, {"obs": x})[0]
    policy.actor_size = session.get_inputs()[0].shape[1]
    return policy


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--speed", type=float, default=.15)
    parser.add_argument("--watch", action="store_true")
    parser.add_argument("--export", type=Path)
    args = parser.parse_args()
    if args.checkpoint.suffix == ".onnx":
        policy = onnx_policy(args.checkpoint)
    else:
        policy = load(args.checkpoint, args.export)
    env = Biped(legacy=policy.actor_size == LEGACY_ACTOR)
    context = nullcontext()
    if args.watch:
        import mujoco.viewer
        context = mujoco.viewer.launch_passive(env.m, env.d)
    with context as viewer:
        if viewer:
            viewer.cam.distance = .6
            viewer.cam.azimuth = 135
            viewer.cam.elevation = -15
        print(json.dumps(evaluate(policy, env, args.speed, viewer)))
