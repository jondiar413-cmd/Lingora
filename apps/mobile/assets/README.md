# Placeholder brand assets — REPLACE BEFORE STORE SUBMISSION

`icon.png` (1024×1024), `adaptive-icon.png` (1024×1024, transparent
foreground), `splash.png` (1242×2688) and `favicon.png` (48×48) are
**programmatically generated placeholders** (Premium Hybrid colours, simple
"L" mark) so builds and store tooling have valid assets to reference.
They are not final brand artwork.

Regenerate: `python3 scripts/generate-placeholder-assets.py` (needs Pillow).
Replace with designer-produced artwork at the same paths/sizes, then verify
the adaptive-icon safe zone and splash `contain` behaviour on device.
