# Inevitabul.github.io

Static golf and pickleball directory published at https://inevitabul.github.io/.

## Verification

Run the same pre-merge check that GitHub Actions runs on every pull request and push to `main`:

```bash
python3 scripts/verify_site.py
```

Optional published-site smoke check:

```bash
python3 scripts/verify_site.py --live-url https://inevitabul.github.io/
```

The check fails if Amazon Associates links, the required disclosure, internal paths, viewport tags, key pages, or the Scottie mini-doc video are wrong.
