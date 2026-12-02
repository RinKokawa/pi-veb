# Contribute a language

Pi Veb ships a browser interface and README in English, Simplified Chinese, Japanese, and Korean. Additional languages are **community contributions**, not a list of promised translations. An issue with a better label or screenshot is welcome even if you can't translate a whole language. Please use sample data, not private launch links or conversation histories.

## Translating the interface

1. Open an issue naming your language (including region or script where relevant). Agree on the locale tag and the name native speakers should see in the picker.
2. In the [source repository](https://github.com/RinKokawa/pi-veb/tree/main/web/locales), copy `web/locales/en.json` to a new file. Translate **values**, not keys: the keys are the original Simplified Chinese UI messages, not text scraped from a running page. Preserve `{0}`, `{1}`, newlines, and meaningful spaces. You can move placeholders to suit the grammar. Keep tool names, slash commands, limits, and the meaning of permission or cost warnings accurate. Don't translate application data, prompts from users, paths, code, or model output.
3. Register the catalog and its native name in `web/i18n.ts`; extend browser language matching if several variants share the same base language. Simplified Chinese uses the source messages directly. Only complete catalogs belong in the picker. There's no remote translation service.
4. Check Settings → General, project navigation, chat, tool presets, and file previews on narrow and wide screens. Check the accessible labels too. With a draft open, switching language should leave that draft, its attachments, and the active session alone. Reloading should retain the chosen language.
5. Run `npm run typecheck` and `npm test`. Add a browser case to `test/i18n-browser.mjs` and run `npm run test:browser` in a test environment with Chromium installed. Catalog tests compare keys and numbered placeholders; they cannot judge fluency, so a second reader is especially helpful.

## Translating a README

Use `README.md` as the reference. Keep the installation and recovery commands, upstream credit, privacy and permission limits, and contribution policy accurate. Add `README.<locale>.md` to the language links at the top of every edition and to `package.json`'s `files` list. Test relative links and use `npm pack --dry-run` to check that the guide ships. Documentation-only PRs are welcome; they needn't announce a matching UI until it exists.
