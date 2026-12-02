"""Rebuild (or --check) the offline dry-air table with CoolProp 7.2.0."""
import argparse
import json
from pathlib import Path

import CoolProp
from CoolProp.CoolProp import PropsSI

VERSION = "7.2.0"
PRESSURE_PA = 101325
OUTPUT = Path(__file__).resolve().parents[1] / "src" / "dry-air.json"


def properties(t_c):
    state = ("T", t_c + 273.15, "P", PRESSURE_PA, "HEOS::Air")
    return {
        "lambdaWmK": PropsSI("conductivity", *state),
        "nuM2s": PropsSI("viscosity", *state) / PropsSI("Dmass", *state),
        "prandtl": PropsSI("Prandtl", *state),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    if CoolProp.__version__ != VERSION:
        raise SystemExit(f"Use CoolProp {VERSION}")
    table = {"id": "dry-air-heos-7.2.0-101325Pa-r1", "pressurePa": PRESSURE_PA,
             "source": "CoolProp 7.2.0 HEOS::Air", "rows": []}
    for t in range(-60, 1001, 10):
        props = {key: float(f"{v:.12g}") for key, v in properties(t).items()}
        table["rows"].append({"temperatureC": t, **props})
    content = json.dumps(table, indent=2) + "\n"
    if not args.check:
        OUTPUT.write_text(content)
        return
    if OUTPUT.read_text() != content:
        raise SystemExit("Stored rows differ from CoolProp")
    worst = 0.0
    for left, right in zip(table["rows"], table["rows"][1:]):
        for offset in (2.5, 5, 7.5):
            for key, actual in properties(left["temperatureC"] + offset).items():
                approx = left[key] + offset / 10 * (right[key] - left[key])
                worst = max(worst, abs(approx / actual - 1))
    print(f'{len(table["rows"])} nodes match. Max sampled relative error: {worst:.5%}')
    if worst > 0.001:
        raise SystemExit("Interpolation error above 0.1% at an interior sample")


if __name__ == "__main__":
    main()
