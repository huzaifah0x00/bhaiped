// Phase-based 50 Hz controller and batched MuJoCo rollout kernel.
// All learned angles are in degrees. Only orientation, gyro and time enter control.
#include <algorithm>
#include <array>
#include <cmath>
#include <mujoco/mujoco.h>

namespace {
constexpr double rad = M_PI / 180;
using Joints = std::array<double, 8>;
constexpr double low[] = {-18, -35, 0, -22}, high[] = {18, 15, 45, 22};
constexpr Joints start = {0, -20, 20, 0, 0, -20, 20, 0};

double limit(double v, double bound) { return std::clamp(v, -bound, bound); }

Joints policy(const double *p, double phase, double ramp, double roll, double pitch, double yaw,
              const double *gyro) {
    Joints goal;
    double s = sin(phase), c = cos(phase);
    double r = limit(roll / rad, 20), b = limit(pitch / rad, 20), y = limit(yaw / rad, 30);
    for (int i = 0; i < 8; i++) {
        int j = i % 4;
        int side = i < 4 ? 1 : -1;
        double offset = p[j] + side * (s * p[j + 4] + c * p[j + 8] + p[j + 20]) +
                        2 * s * c * p[j + 12] + (c * c - s * s) * p[j + 16];
        if (j == 0)
            offset += side * (p[24] * r + p[28] * gyro[0]) + y * (p[32] * c + p[33] * s);
        if (j == 1)
            offset += p[25] * b + p[29] * gyro[1] + y * (p[34] * c + p[35] * s);
        if (j == 2)
            offset += p[26] * b + p[30] * gyro[1] - y * (p[34] * c + p[35] * s) * .7;
        if (j == 3)
            offset += side * (p[27] * r + p[31] * gyro[0]);
        goal[i] = std::clamp(start[i] + ramp * offset, low[j], high[j]);
    }
    return goal;
}
} // namespace

// Columns per control frame are defined in stride.py. One independent model per worker.
extern "C" int run_stride(mjModel *m, mjData *d, const double *p, int frames, int delay, double rate,
                          double motor_speed, double *out, int cols, const double *replay, double slew,
                          int pwm) {
    const int left = mj_name2id(m, mjOBJ_GEOM, "LEFT_sole");
    const int right = mj_name2id(m, mjOBJ_GEOM, "RIGHT_sole");
    const int floor = mj_name2id(m, mjOBJ_GEOM, "floor");
    const int substeps = lround(.02 / m->opt.timestep);
    Joints history[2] = {start, start}, ctrl = start, stall;
    for (int i = 0; i < 8; i++)
        stall[i] = m->actuator_forcerange[2 * i + 1];
    const double omega = 2 * M_PI * .02 * p[36];
    int step = 0;
    for (; step < frames;) {
        double *z = out + step * cols;
        double phase = step * omega + p[37];
        double ramp = std::min(1., (step + 1) * .02 / p[38]);
        const double *a = d->xmat + 9;
        auto goal =
            policy(p, phase, ramp, atan2(a[7], a[8]), asin(-a[6]), atan2(a[3], a[0]), d->qvel + 3);
        Joints command;
        for (int i = 0; i < 8; i++) {
            command[i] = history[0][i] + limit(goal[i] - history[0][i], slew * .02);
            ctrl[i] += limit((delay ? history[delay - 1][i] : command[i]) - ctrl[i], rate * .02);
            d->ctrl[i] = replay ? replay[8 * step + i] : ctrl[i] * rad;
            // Optional export in model degrees before the servo driver applies trims and PWM.
            if (cols >= 102)
                z[94 + i] = d->ctrl[i] / rad;
            if (pwm && !replay) {
                // Firmware uses a 500..2500 us pulse, integer us then PCA9685 ticks.
                constexpr int trim[8] = {-6, 10, -11, -30, -15, -13, -10, -7};
                int sign = i < 4 ? 1 : -1;
                double servo = std::clamp(90 + trim[i] + sign * ctrl[i], 0., 180.);
                double pulse = std::floor(500 + 2000 * servo / 180);
                double ticks = std::floor(pulse * 4096 / 20000);
                d->ctrl[i] = sign * ((ticks * 20000 / 4096 - 500) * .09 - 90 - trim[i]) * rad;
            }
        }
        history[1] = history[0];
        history[0] = command;
        double peak = 0, speed = 0, effort = 0, slip = 0, min_gap = 1.;
        bool fell = false;
        for (int j = 0; j < substeps; j++) {
            if (motor_speed > 0) {
                for (int i = 0; i < 8; i++) {
                    double ratio = limit(d->qvel[6 + i] / (motor_speed * rad), 1);
                    m->actuator_forcerange[2 * i] = -stall[i] * (1 + std::min(0., ratio));
                    m->actuator_forcerange[2 * i + 1] = stall[i] * (1 - std::max(0., ratio));
                }
            }
            mj_step(m, d);
            int contacts = 0;
            double maxslip = 0;
            for (int k = 0; k < d->ncon; k++) {
                auto &ct = d->contact[k];
                if (ct.efc_address < 0)
                    continue;
                if (ct.geom[0] != floor && ct.geom[1] != floor)
                    continue;
                int g = ct.geom[0] == floor ? ct.geom[1] : ct.geom[0];
                if (g != left && g != right) {
                    fell = true;
                    continue;
                }
                contacts |= g == left ? 1 : 2;
                if (j % 4 == 0) {
                    int body = m->geom_bodyid[g];
                    const double *vel = d->cvel + body * 6;
                    const double *center = d->subtree_com + 3;
                    double x = ct.pos[0] - center[0], y = ct.pos[1] - center[1],
                           h = ct.pos[2] - center[2];
                    double vx = vel[3] + vel[1] * h - vel[2] * y, vy = vel[4] + vel[2] * x - vel[0] * h;
                    maxslip = std::max(maxslip, sqrt(vx * vx + vy * vy));
                }
            }
            z[contacts] += 1. / substeps;
            z[46 + j] = contacts;
            slip += 4 * maxslip / substeps;
            for (int i = 0; i < 8; i++) {
                double tau = d->actuator_force[i];
                peak = std::max(peak, fabs(tau));
                speed = std::max(speed, fabs(d->qvel[6 + i]));
                effort += tau * tau;
                z[46 + substeps + i] += tau * tau / substeps;
            }
            if (j % 4 == 0) {
                // Separating axis along pelvis left. Reject legs that overlap laterally.
                double sep = 0;
                for (int n = 0; n < 3; n++) {
                    double dir = d->xmat[10 + 3 * n];
                    sep += dir * (d->geom_xpos[left * 3 + n] - d->geom_xpos[right * 3 + n]);
                }
                for (int g : {left, right})
                    for (int axis = 0; axis < 3; axis++) {
                        double proj = 0;
                        for (int n = 0; n < 3; n++)
                            proj += d->xmat[10 + 3 * n] * d->geom_xmat[9 * g + 3 * n + axis];
                        sep -= fabs(proj) * m->geom_size[g * 3 + axis];
                    }
                min_gap = std::min(min_gap, sep);
            }
        }
        mj_forward(m, d);
        z[4] = d->subtree_com[3];
        z[5] = d->subtree_com[4];
        z[6] = d->qpos[2];
        z[7] = atan2(a[7], a[8]);
        z[8] = asin(-a[6]);
        z[9] = atan2(a[3], a[0]);
        for (int leg = 0; leg < 2; leg++) {
            int g = leg == 0 ? left : right;
            double h = d->geom_xpos[g * 3 + 2];
            for (int n = 0; n < 3; n++)
                h -= fabs(d->geom_xmat[9 * g + 6 + n]) * m->geom_size[3 * g + n];
            z[10 + leg] = h;
            z[12 + leg] = d->geom_xmat[9 * g + 8];
            z[14 + leg] = d->geom_xpos[3 * g];
        }
        z[16] = slip;
        z[17] = peak;
        z[18] = speed / rad;
        z[19] = effort / substeps;
        z[20] = min_gap;
        z[21] = phase;
        std::copy(d->qpos, d->qpos + 15, z + 22);
        std::copy(d->ctrl, d->ctrl + 8, z + 37);
        step++;
        if (fell || a[8] < .65 || d->qpos[2] < .12 || (!replay && (min_gap < 0 || fabs(z[9]) > 1.1))) {
            z[45] = 1;
            break;
        }
    }
    for (int i = 0; i < 8; i++) {
        m->actuator_forcerange[2 * i] = -stall[i];
        m->actuator_forcerange[2 * i + 1] = stall[i];
    }
    return step;
}
