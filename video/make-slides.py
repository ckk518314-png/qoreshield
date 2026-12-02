#!/usr/bin/env python3
"""Build QoreShield demo-video slides (1920x1080 PNGs) from REAL terminal
output recorded on the Diana testnet, 2026-12-02. No mocked output."""
from PIL import Image, ImageDraw, ImageFont
import os

OUT = os.path.expanduser("~/workspace/qorechain/qoreshield/video/slides")
os.makedirs(OUT, exist_ok=True)
W, H = 1920, 1080
BG = (8, 18, 38)
PANEL = (13, 30, 58)
CYAN = (56, 224, 255)
GREEN = (74, 222, 128)
RED = (248, 113, 113)
WHITE = (235, 240, 245)
MUTED = (148, 163, 184)
TITLE_F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 64)
SUB_F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 36)
TERM_F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 30)
TERM_S = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 26)
CAP_F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 34)

def base():
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 10], fill=CYAN)
    return img, d

def caption(d, text):
    d.rectangle([0, H - 110, W, H], fill=(5, 12, 26))
    d.text((80, H - 88), text, font=CAP_F, fill=CYAN)

def title_slide(d, title, lines):
    d.text((80, 120), title, font=TITLE_F, fill=WHITE)
    y = 260
    for ln in lines:
        d.text((80, y), ln, font=SUB_F, fill=MUTED)
        y += 64

def term_slide(path, heading, lines, cap, accent=GREEN):
    img, d = base()
    d.text((80, 60), heading, font=TITLE_F, fill=WHITE)
    d.rounded_rectangle([70, 170, W - 70, H - 150], radius=18, fill=PANEL)
    y = 200
    for text, color in lines:
        for chunk in wrap(text, TERM_F if len(text) < 105 else TERM_S, W - 200):
            d.text((100, y), chunk, font=TERM_F if len(text) < 105 else TERM_S,
                   fill=color)
            y += 40 if len(text) < 105 else 34
    caption(d, cap)
    img.save(path)

def wrap(text, font, maxw):
    if ImageDraw.Draw(Image.new("RGB", (1, 1))).textlength(text, font=font) <= maxw:
        return [text]
    out, cur = [], ""
    for word in text.split(" "):
        t = (cur + " " + word).strip()
        if ImageDraw.Draw(Image.new("RGB", (1, 1))).textlength(t, font=font) <= maxw:
            cur = t
        else:
            out.append(cur)
            cur = word
    if cur:
        out.append(cur)
    return out

# 1 — title (uses the cover art as background)
from PIL import Image as I
cover = I.open(os.path.expanduser("~/workspace/qorechain/qoreshield/cover.png")).resize((W, H))
cover.save(f"{OUT}/01-title.png")

# 2 — the four gates
img, d = base()
title_slide(d, "Four gates before money moves", [
    "1  VENDOR SIGNATURE — ML-DSA-87 invoice signature,",
    "     verified against the key the chain holds for the vendor",
    "2  SCREEN — heuristic + LLM screen for prompt injection",
    "3  ON-CHAIN RULES — send-only key, 1 QOR / tx, 3 QOR / day",
    "4  VAULT — guardian ML-DSA-87 signature, one per nonce",
])
caption(d, "No single check can be bypassed — the chain enforces the last two")
img.save(f"{OUT}/02-gates.png")

# 3 — registrations + link (real output, trimmed)
term_slide(f"{OUT}/03-register.png", "Keys on chain", [
    ("owner  ML-DSA-87 registered  FB38C7AB…44BF89B", GREEN),
    ("gas    ML-DSA-87 registered  EC66AFC3…FE1D6E3", GREEN),
    ("vendor hosting-co registered  71F772BF…C1BA07A", GREEN),
    ("vendor domain-reg registered  E7F2A4C3…5DA8EE", GREEN),
    ("agent linked: send-only, 1 QOR/tx, 3 QOR/day, 24h", WHITE),
    ("  owner tx 854A6472…0FA6D0AB5  hybrid ML-DSA-87: verified", MUTED),
], "Owner, agent and both vendors register post-quantum keys")

# 4 — demo run (real output)
term_slide(f"{OUT}/04-demo.png", "Live demo run — 5 invoices", [
    ("- Server hosting: 0.8 QOR  [PAY]  PAID  842A5C20…", GREEN),
    ("- Domain renewal: 0.5 QOR  [PAY]  PAID  73D558BA…", GREEN),
    ("- Unknown sender: 5 QOR  [REJECT] not on approved list", RED),
    ("- API credits: 1 QOR  [PAY]  PAID  8AC91923…", GREEN),
    ("- Monitoring: 0.9 QOR  [PAY]  REFUSED BY THE CHAIN", RED),
    ("  daily limit 3000000uqor exceeded: spent 2300000,", MUTED),
    ("  remaining 700000, attempted 900000", MUTED),
    ("3 paid, 1 refused by the chain, 1 rejected by screening", WHITE),
], "The chain itself refused the over-limit payment")

# 5 — self-heal (real output)
term_slide(f"{OUT}/05-selfheal.png", "Self-heal", [
    ("compromise signal: 1 screened rejection — rotating", WHITE),
    ("old agent key revoked  15004A6F…F8075A", RED),
    ("fresh agent key  ed25519 7ba42732…", GREEN),
    ("agent linked: 0.5 QOR/tx, 1.5 QOR/day, 24h", WHITE),
    ("  owner tx AB65BC09…6191  hybrid ML-DSA-87: verified", MUTED),
    ("self-heal done: incident INC-e7ee8fa2 anchored", GREEN),
    ("in revoke tx memo", GREEN),
], "One attack, and the agent rotates to a fresh key at halved limits")

# 6 — vault (real output)
term_slide(f"{OUT}/06-vault.png", "The vault", [
    ("vault deployed  0x3a04f5b01a3c3051a19cd6cb820cf3c1f0309853", WHITE),
    ("funded vault with 1 QOR  0x2a582bf3…167e83", GREEN),
    ("guardian ML-DSA-87 signature ready (nonce 0, 0.5 QOR)", WHITE),
    ("WITHDREW 0.5 QOR from the vault  0x02691c53…bed3", GREEN),
    ("vault balance 0.5 QOR  nonce 1  locked false", MUTED),
    ("caps 1 QOR per withdrawal / 3 QOR per day", MUTED),
], "Money leaves only on the guardian's post-quantum signature")

# 7 — attack lab (real output)
term_slide(f"{OUT}/07-attacks.png", "Attack lab — 6 attacks", [
    ("1 forged vendor signature  REFUSED — sig does not verify", GREEN),
    ("2 prompt injection  REFUSED — pattern detected", GREEN),
    ("3 unknown vendor  REFUSED — not on approved list", GREEN),
    ("4 over the limit  REFUSED — per-tx limit exceeded", GREEN),
    ("5 stolen key after revoke  REFUSED — key unbound/revoked", GREEN),
    ("6 vault forged signature  REFUSED — BadPqcSignature", GREEN),
    ("qoreshield attack lab: 6 attacks, all refused", WHITE),
], "Every attack ends in a refusal, with the evidence on chain")

# 8 — closing
img, d = base()
title_slide(d, "Verify it yourself", [
    "github.com/ckk518314-png/qoreshield",
    "",
    "node src/verify.mjs   — 20/20 checks passed, read-only",
    "node src/attack-lab.mjs  — 6 attacks, all refused",
    "",
    "QoreShield — built for QoreChain Build Before Q-Day",
    "Post-Quantum AI Agents · Diana testnet · Dec 2026",
])
caption(d, "Every hash in the README links to the explorer")
img.save(f"{OUT}/08-close.png")
print("slides:", sorted(os.listdir(OUT)))
