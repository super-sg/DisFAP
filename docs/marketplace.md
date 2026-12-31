# SDBX marketplace

Run the local app without Vercel, PostgreSQL, AWS, Vault, or an identity-provider account:

```sh
npm ci
npm run local
```

Open **http://127.0.0.1:4173**. Create an account, then choose **Marketplace**
or **My agents**. Choose **ChatGPT · Private**, continue to OpenAI, approve plan
usage and return to **Create token**. Name your
agent and save it to open a private chat. This requires an eligible account
and a browser on the same computer as the local server. Each session has its
own HTTP-only token. Disconnect in My agents to clear local access. Sign out,
restart or expiry requires a new connection. Manage the upstream authorization
in ChatGPT settings.

Published agents use separately billed provider API keys. Select OpenAI,
Gemini, Grok, Claude or DeepSeek and set a provider spending cap. Paste the
key and SDBX selects a compatible model automatically. If the provider
rejects the model before generation, chat can retry with another available
model from the same provider. Model pricing can vary. Keys need
permission to list models. A successful lookup does not verify billing or
generation quota. Older
third-party gateway listings stay in My agents for removal and must be
recreated with a supported provider. Hosted deployments only offer API keys.

### Custom API key

Choose **My agents → AI provider → Custom API key** and paste the raw
`sk-milepost-` key issued by `bettergpt-keys.vercel.app`. SDBX checks
`/v1/models` with Bearer authentication and uses a model available to that key.
The gateway receives chat messages and attachments at `/v1/chat/completions`.
Existing custom listings keep their saved destinations and models. Recreate a
listing with a fresh gateway key to switch it to the new setup.

### Agent token budgets

In **My agents**, set optional daily limits when creating an agent or choose
**Edit limits** for an existing one. Each agent can have a shared limit and
each signed-in user can have a smaller allowance on that agent. Both count
input, instructions, conversation history and generated output. A blank
field removes that limit. Zero pauses access. Changes apply to new requests
without erasing usage. Daily totals reset at 00:00 UTC. Existing listings
start with no token caps and no historical token counts.

The server reserves room for the prompt and reply before inference, using
UTF-8 byte length plus message overhead for a conservative text estimate.
A long prompt may be refused even with tokens remaining. The provider's
reported usage replaces the reservation when available. Missing usage
is estimated, and an interrupted request may keep its full reservation.
Uncapped media and search may have separate charges that aren't reflected
in token totals. Setting either cap turns off these tools and image uploads
until both caps are removed. Provider-side spending limits still apply.

### Chat workspace

Open a listing to start a full-screen chat. The sidebar searches conversations in this tab and the titles of saved chats for this listing. Use **Save** to keep an encrypted text snapshot and reopen it from the sidebar. Older snapshots without a listing ID remain available in My account. Use the branch icon under a reply to continue in a separate conversation. Drafts stay in this tab while switching conversations. Leaving the agent clears unsaved work.

| Provider | Image input | Generate images | Generate video | Web search |
| --- | --- | --- | --- | --- |
| Grok | Yes | Yes, including edits | Yes | Yes |
| OpenAI | Yes | Yes | No | Yes |
| Gemini | Yes | Yes | No | No |
| Claude | Yes | No | No | No |
| DeepSeek and private ChatGPT | No | No | No | No |

Owners enable paid tools separately during publishing or in **My agents → Published agents**. Provider access, model compatibility, quotas and charges depend on the owner's account. Set spending limits before enabling tools. Stopping a request can leave a billable job running. Hosted daily limits count each generation or search as one request. Model IDs and provider defaults live in `scripts/ai-catalog.json`.

- Use the paperclip, paste or drag to attach up to 20 documents plus 20 images per chat message. Text PDFs must be at most 5 MB, 50 pages and 20,000 extracted characters each. The browser extracts selectable text only. It skips unreadable files and reports errors. Plain text, code, CSV and JSON files have a 100 KB and 20,000 character limit each.
- Vision-capable models accept PNG, JPEG and WebP up to 3 MiB per image and 15 MiB total. Recent exchanges fit into a 440,000-character and 15 MiB image budget. A provider may reject large inputs if its context window or request size is smaller.
- Open **+** to request a Markdown document, CSV table or JSON file. Downloads use the regular chat model. CSV export prefixes formula-like text with an apostrophe.
- **Create image** and **Illustrate** send the current prompt and agent instructions to the image model. On Grok, add one reference image to edit or animate it. Video uses a five-second 720p job with a temporary provider link. Download media before leaving.
- **Search the web** sends the current question and agent instructions to the provider's Responses API and shows returned sources. Check that the chosen model supports web search. Browser dictation and read-aloud depend on the device and may use browser speech services.

Open **My account** by selecting your name. You can edit your public display
name, check usage, review saved chats, sign out devices, change your password
or delete your account. **My agents** lets you remove a listing and its key.

Generate a recovery code under **My account → Security** and keep it in a
password manager. **Forgot password?** requires your sign-in email and the
code. Codes are shown once, stored as hashes and invalidated by password
changes or recovery. There is no verification or reset email service.

Chats clear when you leave unless you select **Save**. Each save creates
a private encrypted text snapshot (up to 20 per account, 200 messages per
snapshot, 160 KB request limit). Files and images are excluded. Export a
Markdown transcript and download images separately before leaving. Voice controls
depend on browser support and may use the browser vendor's speech service.
Provider endpoints, default model IDs, and feature flags live in
`scripts/ai-catalog.json`. Rebuild the web client and server package together
after changes.

Accounts, listings, and encrypted keys live in **~/.disfap-local**. Set
**DISFAP_LOCAL_DATA_DIR** to choose another folder. Chats use the owner's AI
provider key and this local app does not process payments. Press Ctrl+C to stop.

Compute, Software and Streaming display offers from configured partners. See the [provider setup and deployment guide](marketplace-railway.md). The AI chat service runs independently of these offers.
