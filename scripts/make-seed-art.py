#!/usr/bin/env python3
"""Generate simple SVG placeholders for the Querétaro pilot seed."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "uploads"
OUT.mkdir(exist_ok=True)

AVATARS = [
    ("plumber-carlos.svg", "#1F6F6A", "CM"),
    ("plumber-luis.svg", "#C46B3A", "LH"),
    ("plumber-miguel.svg", "#2C4A6E", "MS"),
    ("plumber-roberto.svg", "#6B5B4F", "RV"),
]

SCENES = [
    ("seed-wc.svg", "#D7E4E2", "WC", "Fuga en la base del WC"),
    ("seed-fuga.svg", "#E7D7C9", "FUGA", "Goteo bajo el lavabo"),
    ("seed-humedad.svg", "#D9D3C7", "MURO", "Humedad en muro"),
    ("seed-tarja.svg", "#D5E0EA", "TARJA", "Tarja de cocina tapada"),
    ("seed-done.svg", "#D7E8D4", "LISTO", "Trabajo terminado"),
    ("seed-ine.svg", "#EFE8DC", "INE", "Identificación oficial"),
]


def avatar(path: Path, color: str, initials: str) -> None:
    path.write_text(
        f'''<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">
  <rect width="320" height="320" rx="160" fill="{color}"/>
  <circle cx="160" cy="124" r="52" fill="#F6F1EA"/>
  <path d="M62 268c18-62 58-92 98-92s80 30 98 92" fill="#F6F1EA"/>
  <text x="160" y="300" text-anchor="middle" font-family="Georgia, serif" font-size="28" fill="#F6F1EA">{initials}</text>
</svg>
''',
        encoding="utf-8",
    )


def scene(path: Path, bg: str, stamp: str, caption: str) -> None:
    path.write_text(
        f'''<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720">
  <rect width="960" height="720" fill="{bg}"/>
  <rect x="48" y="48" width="864" height="624" rx="28" fill="#fff" opacity="0.55"/>
  <circle cx="250" cy="300" r="90" fill="#1F6F6A" opacity="0.18"/>
  <rect x="390" y="220" width="280" height="180" rx="18" fill="#10242C" opacity="0.12"/>
  <text x="480" y="340" text-anchor="middle" font-family="Georgia, serif" font-size="64" fill="#10242C">{stamp}</text>
  <text x="480" y="620" text-anchor="middle" font-family="sans-serif" font-size="28" fill="#10242C">{caption}</text>
</svg>
''',
        encoding="utf-8",
    )


for name, color, initials in AVATARS:
    avatar(OUT / name, color, initials)

for name, bg, stamp, caption in SCENES:
    scene(OUT / name, bg, stamp, caption)

print(f"wrote seed art to {OUT}")
