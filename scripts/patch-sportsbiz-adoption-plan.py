"""Surgical patch for DeepIntel_SportsBiz_Adoption_Plan.docx — flips the
"Auth is a demo cookie" Known Limitation to reflect B4b (real Supabase
Auth) shipping in May 2026.

Run from the deepintel-app directory:
    python scripts/patch-sportsbiz-adoption-plan.py

Edits the .docx in place; backup copied to %TEMP%/docx_backups first.
"""

import sys, os, shutil, tempfile
from docx import Document

sys.stdout.reconfigure(encoding="utf-8")

DOCX_PATH = os.path.join("docs", "DeepIntel_SportsBiz_Adoption_Plan.docx")
BACKUP_DIR = os.path.join(tempfile.gettempdir(), "docx_backups")

OLD_KNOWN_LIMITATION = (
    "Auth is a demo cookie (SESSION_COOKIE) gated by isDemoUserId — fine "
    "for a personal demo, not acceptable for company use."
)
NEW_KNOWN_LIMITATION = (
    "Auth was originally a demo cookie (SESSION_COOKIE / isDemoUserId); "
    "as of May 2026 (B4b) this was replaced with real Supabase Auth, so "
    "this limitation no longer applies. Google Workspace SSO integration "
    "(see §3.1) is still the next step for company-wide adoption."
)

OLD_SSO_ITEM = (
    "Replace the demo cookie auth (SESSION_COOKIE / isDemoUserId) with "
    "Supabase Auth backed by SportsBiz Google Workspace SSO."
)
NEW_SSO_ITEM = (
    "Replace the demo cookie auth (SESSION_COOKIE / isDemoUserId) with "
    "Supabase Auth backed by SportsBiz Google Workspace SSO. "
    "[Partially done — the Supabase Auth swap shipped in B4b (May 2026); "
    "the remaining work is wiring Google Workspace SSO as the identity "
    "provider behind it.]"
)

def patch_paragraph(p, old, new):
    """Replace text while preserving the paragraph's style (run-level
    formatting is lost on the replaced text — acceptable here because
    these are plain prose bullets with no inline formatting)."""
    if old not in p.text:
        return False
    # Rewrite via the first run so the paragraph style sticks; drop the
    # remaining runs that held the rest of the old text.
    new_text = p.text.replace(old, new)
    for r in p.runs:
        r.text = ""
    if p.runs:
        p.runs[0].text = new_text
    else:
        p.add_run(new_text)
    return True


def main():
    os.makedirs(BACKUP_DIR, exist_ok=True)
    backup_path = os.path.join(BACKUP_DIR, "DeepIntel_SportsBiz_Adoption_Plan.docx")
    shutil.copy2(DOCX_PATH, backup_path)
    print(f"Backed up to {backup_path}")

    d = Document(DOCX_PATH)

    patched_known = False
    patched_sso = False

    for p in d.paragraphs:
        if not patched_known and OLD_KNOWN_LIMITATION in p.text:
            patch_paragraph(p, OLD_KNOWN_LIMITATION, NEW_KNOWN_LIMITATION)
            patched_known = True
            print(f"  - Patched Known Limitation paragraph (chars: {len(p.text)})")
        if not patched_sso and OLD_SSO_ITEM in p.text:
            patch_paragraph(p, OLD_SSO_ITEM, NEW_SSO_ITEM)
            patched_sso = True
            print(f"  - Patched §3.1 SSO item (chars: {len(p.text)})")

    # The OLD strings use em-dash (—); the pandoc-extracted markdown
    # rendered them as triple hyphens. python-docx sees the real em-dash
    # in the .docx body. Fall back to triple-hyphen variants if needed.
    if not patched_known:
        alt = OLD_KNOWN_LIMITATION.replace("—", "---")
        for p in d.paragraphs:
            if alt in p.text:
                patch_paragraph(p, alt, NEW_KNOWN_LIMITATION)
                patched_known = True
                print(f"  - Patched Known Limitation (triple-hyphen variant)")
                break

    if not patched_known:
        print("  ! Known Limitation paragraph NOT found — inspect the .docx")
    if not patched_sso:
        print("  ! §3.1 SSO item NOT found — inspect the .docx")

    d.save(DOCX_PATH)
    print(f"Saved {DOCX_PATH}")


if __name__ == "__main__":
    main()
