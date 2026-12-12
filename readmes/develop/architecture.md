# Architecture, privacy and validation

[← Documentation](./README.md)

## Architecture

<p align="center">
  <img src="../../assets/framework.png" alt="BrowserTranslate architecture and direct provider connections" width="760">
</p>

LLM and machine-translation requests run in the **extension's background script** (a service worker in Chrome and Edge, an event page in Firefox). Website JavaScript is not given your API key. Content scripts display results and integrate with pages/players; site-specific caption retrieval may also run in content or page context. There is no project-operated relay.

## Privacy and local data

The project operates no relay and collects no telemetry: no analytics, remote error reporting or remote logging. This does **not** mean all processing is local: cloud providers receive the text you ask them to translate, while a local runtime can keep model processing on your machine. Caption retrieval contacts the relevant video site. Opening the settings page (unless **Check for updates automatically** is off), or pressing **Check for updates** there, asks GitHub for the newest release, sending nothing about you or your settings; services receive normal network metadata such as your IP address.

Settings, API keys and the translation cache are stored in the browser's extension storage (`chrome.storage.local`; Firefox's equivalent). **The extension does not encrypt API keys.** A settings export is encrypted as a whole (AES-256-GCM), since a self-hosted server's address is as private as a key; the encryption key is derived by PBKDF2 from a random password, which is shown once and stored nowhere. Only the format, the `encrypted` field, the extension version and the export time stay readable. API keys are left out unless asked for. The cache is one storage key per translation, with no index to keep in step; past 5 MB the oldest entries are dropped until 4 MB remain, so it never competes with settings for the browser's 10 MB. Cache is not exported. No browsable translation-history feature is maintained.

Firefox's install prompt declares that website content is sent elsewhere: that is the text you translate going to the service you selected, never to this project.

## Formulas

Math renderers keep two or three copies of each formula in the page (hidden MathML, the TeX source, the visible rendering), so reading a formula as text sends all of them. Text that contains a formula is read with each formula replaced by a numbered token (`⟦0⟧`), and only requests that carry tokens get one extra prompt rule to keep them. All other text is read exactly as the browser reads it, with prompts and cache keys unchanged. The translation is rendered with each token replaced by a copy of the page's MathML, rebuilt with presentation attributes only (no ids, handlers, links or styles). Full-page translations live in the page itself, where the renderer's stylesheet applies, so they use a copy of the page's own rendering instead, without ids, handlers or scripts; display formulas are not sent or copied at all, since the text is cut around them (`pageTranslate/units.ts`). Model output is only ever inserted as text nodes, so a model can point at formulas the page already had but cannot add markup. A token the services or the model mangle or invent is read leniently or dropped, never shown. A result that loses or repeats a formula is still shown but never cached, and a page batch that does so is retried one segment at a time.

## Response validation

Obvious passages never receive dictionary-mode instructions. Short selections retain model choice, but dictionary entries must correspond to the entire selection, not one extracted word. Suspicious structured output is buffered and validated; the card receives an explicit result type instead of guessing from `{`.

An invalid selection response gets at most **one text-only correction request**. Invalid page/subtitle batches fall back to **one text-only request per uncached segment**. Corrections can cost extra tokens; transport retries are separate. Persistent format failures show an error rather than raw protocol JSON and are not cached.

Batch IDs must be complete and unique; results are restored to input order, and non-string values are rejected rather than coerced. Protocol-aware cache keys and cache-read validation isolate older unchecked LLM results. Literal structured source content can still be translated as text.

**Format validation cannot guarantee semantic accuracy or detect every omission.** Source-language labels are local display hints, including a conservative mixed-script label; they never block or route requests.
