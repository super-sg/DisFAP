import { useState, type JSX } from 'react';

import type { AiProvider, ApiClient } from '../api/client.js';
import { AiKeyPanel } from './AiKeyPanel.js';
import { RENTAL_HOUR_DURATIONS } from './launch-types.js';
import styles from './LaunchPage.module.css';

interface OwnerForm {
  softwareName: string;
  version: string;
  category: string;
  description: string;
  studyId: string;
  os: 'windows' | 'linux';
  hourlyRateUsd: number;
  maxDurationHours: number;
  username: string;
  password: string;
  applicationProfile: 'libreoffice-writer' | 'web-browser';
  aiProviderChoice: 'custom-app' | 'native' | AiProvider;
  applicationUrl: string;
  nativeProvider: AiProvider;
  nativeModel: string;
}

export interface OwnerListingFormProps {
  api: ApiClient;
  /** Called after a listing is created so the caller can refresh the catalog. */
  onPublished: (licenseId: string) => void | Promise<void>;
}

function initialForm(): OwnerForm {
  return {
    softwareName: 'New AI agent',
    version: 'AI agent',
    category: 'productivity',
    description: 'Owner-funded AI chat for focused research and writing.',
    os: 'linux',
    hourlyRateUsd: 2.5,
    maxDurationHours: 4,
    username: '',
    password: '',
    applicationProfile: 'web-browser',
    aiProviderChoice: 'native',
    applicationUrl: '',
    nativeProvider: 'chatgpt',
    nativeModel: '',
    studyId: '',
  };
}

/** Owner "List software" form (evaluation path). */
export function OwnerListingForm({ api, onPublished }: OwnerListingFormProps): JSX.Element {
  const [form, setForm] = useState<OwnerForm>(initialForm);
  const [mode, setMode] = useState<'choose' | 'ai-agent' | 'software'>('choose');
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [published, setPublished] = useState<string | null>(null);

  const patch = <K extends keyof OwnerForm>(key: K, value: OwnerForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const publish = async (): Promise<void> => {
    setError(null);
    setPublished(null);
    if (form.applicationProfile === 'web-browser' && form.aiProviderChoice === 'custom-app') {
      try {
        const url = new URL(form.applicationUrl);
        if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
          throw new Error('invalid URL');
        }
      } catch {
        setError('Enter a valid HTTPS URL for your custom AI app.');
        return;
      }
    }
    setPublishing(true);
    try {
      const created = await api.createLicense({
        softwareName: form.softwareName,
        version: form.version,
        category: form.category,
        description: form.description,
        ...(form.studyId.trim() ? { studyId: form.studyId.trim() } : {}),
        os: form.os,
        hourlyRateUsd: form.hourlyRateUsd,
        maxDurationHours: form.maxDurationHours,
        ...(form.applicationProfile === 'libreoffice-writer'
          ? { credentials: { username: form.username, password: form.password, demoOnly: true } }
          : {}),
        applicationProfile: form.applicationProfile,
        ...(form.applicationProfile === 'web-browser' && form.aiProviderChoice === 'native'
          ? {
              native: true,
              aiProvider: form.nativeProvider,
              ...(form.nativeModel.trim() ? { aiModel: form.nativeModel.trim() } : {}),
            }
          : {}),
        ...(form.applicationProfile === 'web-browser' &&
        form.aiProviderChoice !== 'custom-app' &&
        form.aiProviderChoice !== 'native'
          ? { aiProvider: form.aiProviderChoice }
          : {}),
        ...(form.applicationProfile === 'web-browser' && form.aiProviderChoice === 'custom-app'
          ? { applicationUrl: form.applicationUrl }
          : {}),
      });
      setPublished(created.id);
      setForm((prev) => ({ ...prev, password: '' }));
      await onPublished(created.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to publish listing');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className={styles.ownerForm}>
      {mode === 'choose' ? (
        <section aria-labelledby="listing-choice-title">
          <h2 id="listing-choice-title" className={styles.fieldLabel}>What would you like to create?</h2>
          <p className={styles.fieldHelp}>Publish an AI agent for renters, or list another remote app.</p>
          <div className={styles.listingChoiceGrid}>
            <button
              type="button"
              className={styles.listingChoiceCard}
              onClick={() => {
                setForm((prev) => ({
                  ...prev,
                  softwareName: 'New AI agent',
                  version: 'AI agent',
                  applicationProfile: 'web-browser',
                  aiProviderChoice: 'native',
                  nativeProvider: 'chatgpt',
                }));
                setMode('ai-agent');
              }}
            >
              <strong>Create an AI agent</strong>
              <span>Connect a Mile-Post key, set a price, and publish a renter-ready chat.</span>
            </button>
            <button
              type="button"
              className={styles.listingChoiceCard}
              onClick={() => {
                setForm((prev) => ({
                  ...prev,
                  softwareName: 'Custom AI research app',
                  version: 'Custom app',
                  applicationProfile: 'web-browser',
                  aiProviderChoice: 'custom-app',
                }));
                setMode('software');
              }}
            >
              <strong>List another app</strong>
              <span>Offer a remote application or organization provider seat.</span>
            </button>
          </div>
        </section>
      ) : (
        <>
      <button type="button" className={styles.categoryChip} onClick={() => setMode('choose')}>
        ← Choose a different listing type
      </button>
      <header>
        <h2 className={styles.fieldLabel}>{mode === 'ai-agent' ? 'Create an AI agent' : 'Create a listing'}</h2>
        <p className={styles.fieldHelp}>
          {mode === 'ai-agent'
            ? '1. Get a Mile-Post key  2. Add your listing details  3. Publish. Renters open the chat without seeing your key.'
            : 'Set up a remote app listing for renters.'}
        </p>
      </header>
      {mode === 'ai-agent' && <AiKeyPanel api={api} initialProvider="chatgpt" lockProvider />}
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor="own-name">
          {mode === 'ai-agent' ? 'AI agent name' : 'Application name'}
        </label>
        <input
          id="own-name"
          className={styles.fieldInput}
          value={form.softwareName}
          onChange={(e) => patch('softwareName', e.target.value)}
        />
      </div>
      {mode === 'software' && (
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor="own-version">
          Version
        </label>
        <input
          id="own-version"
          className={styles.fieldInput}
          value={form.version}
          onChange={(e) => patch('version', e.target.value)}
        />
      </div>
      )}
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor="own-category">
          Category
        </label>
        <select
          id="own-category"
          className={styles.fieldSelect}
          value={form.category}
          onChange={(e) => patch('category', e.target.value)}
        >
          <option value="engineering">Engineering</option>
          <option value="design">Design</option>
          <option value="development">Development</option>
          <option value="data-science">Data science</option>
          <option value="productivity">Productivity</option>
        </select>
      </div>
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor="own-desc">
          Description
        </label>
        <input
          id="own-desc"
          className={styles.fieldInput}
          value={form.description}
          onChange={(e) => patch('description', e.target.value)}
        />
      </div>
      {mode === 'software' && (
        <>
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor="own-os">
          Operating system
        </label>
        <select
          id="own-os"
          className={styles.fieldSelect}
          value={form.os}
          disabled
        >
          <option value="linux">linux</option>
          <option value="windows">windows</option>
        </select>
      </div>
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor="own-app-profile">
          Application profile
        </label>
        <select
          id="own-app-profile"
          className={styles.fieldSelect}
          value={form.applicationProfile}
          onChange={(e) => patch('applicationProfile', e.target.value as OwnerForm['applicationProfile'])}
        >
          <option value="web-browser">Web browser (owner-hosted AI app)</option>
          <option value="libreoffice-writer">LibreOffice Writer</option>
        </select>
        <span className={styles.fieldHelp}>
          The browser opens an AI app in the isolated desktop. Do not share your personal provider login; choose a
          provider seat below if your organization plan permits individual renter access.
        </span>
      </div>
        </>
      )}
      {form.applicationProfile === 'web-browser' && (
        <>
          {mode === 'software' && (
          <div className={styles.fieldRow}>
            <label className={styles.fieldLabel} htmlFor="own-ai-provider">AI access type</label>
            <select
              id="own-ai-provider"
              className={styles.fieldSelect}
              value={form.aiProviderChoice}
              onChange={(e) => patch('aiProviderChoice', e.target.value as OwnerForm['aiProviderChoice'])}
            >
              <option value="native">DisFAP-hosted AI (owner-funded)</option>
              <option value="custom-app">Owner-hosted AI app (e.g. LibreChat)</option>
              <option value="chatgpt">ChatGPT organization seat</option>
              <option value="gemini">Gemini organization seat</option>
              <option value="claude">Claude organization seat</option>
            </select>
          </div>
          )}
          {form.aiProviderChoice === 'native' ? (
            <>
              {mode === 'software' && (
              <div className={styles.fieldRow}>
                <label className={styles.fieldLabel} htmlFor="own-native-provider">
                  Native AI provider
                </label>
                <select
                  id="own-native-provider"
                  className={styles.fieldSelect}
                  value={form.nativeProvider}
                  onChange={(e) => patch('nativeProvider', e.target.value as AiProvider)}
                >
                  <option value="chatgpt">OpenAI (ChatGPT)</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="claude">Anthropic Claude</option>
                </select>
              </div>
              )}
              <div className={styles.fieldRow}>
                <label className={styles.fieldLabel} htmlFor="own-native-model">
                  Model (optional)
                </label>
                <input
                  id="own-native-model"
                  className={styles.fieldInput}
                  value={form.nativeModel}
                  onChange={(e) => patch('nativeModel', e.target.value)}
                  placeholder="provider default"
                  maxLength={128}
                />
                <span className={styles.fieldHelp}>
                  Renters get a chat in DisFAP after they rent your agent. Your key stays server-side
                  and is never sent to them. Save the Mile-Post key above before publishing.
                </span>
              </div>
            </>
          ) : form.aiProviderChoice === 'custom-app' ? (
            <div className={styles.fieldRow}>
              <label className={styles.fieldLabel} htmlFor="own-app-url">Your custom AI app URL</label>
              <input
                id="own-app-url"
                className={styles.fieldInput}
                type="url"
                inputMode="url"
                autoComplete="url"
                required
                value={form.applicationUrl}
                onChange={(e) => patch('applicationUrl', e.target.value)}
                placeholder="https://your-research-app.example/"
              />
              <span className={styles.fieldHelp}>
                Deploy LibreChat, Open WebUI, or your own app, then paste its URL. HTTPS only. Your app must keep its
                AI provider API key server-side and enforce its own budget and quota. Never include provider keys,
                login credentials, or access tokens in this URL. Provider/model usage is billed to you; renters
                separately pay the hourly DisFAP workspace rate. See docs/runbooks/owner-api-app-librechat.md.
              </span>
            </div>
          ) : (
            <p className={styles.fieldHelp} role="note">
              Before a renter starts, invite that renter’s own provider account and assign an individual seat.
              Use only an organization plan that permits this access. The renter signs in and completes their own
              MFA in the browser. DisFAP does not collect credentials, provision provider seats, or revoke them;
              you must manage provider access separately. Provider charges and DisFAP workspace charges are separate.
            </p>
          )}
        </>
      )}
      {mode === 'software' && (
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor="own-study-id">
          Study/cohort ID (optional)
        </label>
        <input
          id="own-study-id"
          className={styles.fieldInput}
          maxLength={128}
          value={form.studyId}
          onChange={(e) => patch('studyId', e.target.value)}
          placeholder="e.g. cohort-2026-a"
        />
        <span className={styles.fieldHelp}>
          Stored as listing metadata, separate from credentials. The app owner remains responsible for model usage records.
        </span>
      </div>
      )}
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor="own-rate">
          Hourly rate (USD)
        </label>
        <input
          id="own-rate"
          type="number"
          min={0}
          step={0.5}
          className={styles.fieldInput}
          value={form.hourlyRateUsd}
          onChange={(e) => patch('hourlyRateUsd', Number(e.target.value))}
        />
      </div>
      <div className={styles.fieldRow}>
        <label className={styles.fieldLabel} htmlFor="own-duration">
          Access duration
        </label>
        <select
          id="own-duration"
          className={styles.fieldSelect}
          value={form.maxDurationHours}
          onChange={(e) => patch('maxDurationHours', Number(e.target.value))}
        >
          {RENTAL_HOUR_DURATIONS.map((h) => (
            <option key={h} value={h}>
              Up to {h} hour{h > 1 ? 's' : ''} per rental
            </option>
          ))}
        </select>
        <span className={styles.fieldHelp}>
          The renter can choose any duration up to this maximum. The limit is enforced by the API before a VM
          is launched.
        </span>
      </div>
      {form.applicationProfile === 'libreoffice-writer' && (
        <>
          <div className={styles.fieldRow}>
            <label className={styles.fieldLabel} htmlFor="own-user">Disposable Linux account username</label>
            <input
              id="own-user"
              className={styles.fieldInput}
              autoComplete="off"
              value={form.username}
              onChange={(e) => patch('username', e.target.value)}
            />
          </div>
          <div className={styles.fieldRow}>
            <label className={styles.fieldLabel} htmlFor="own-pass">Disposable Linux account password</label>
            <input
              id="own-pass"
              className={styles.fieldInput}
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => patch('password', e.target.value)}
            />
            <span className={styles.fieldHelp}>
              Only for this offline software demo. Never enter an AI provider key, consumer account password, or
              reusable personal credential.
            </span>
          </div>
        </>
      )}
      <button className={styles.startButton} onClick={() => void publish()} type="button" disabled={publishing}>
        {publishing ? 'Publishing…' : mode === 'ai-agent' ? 'Publish AI agent' : 'Publish Listing'}
      </button>
      {published && (
        <div className={styles.success} role="status">
          {mode === 'ai-agent'
            ? 'Your AI agent is published and available in the renter marketplace.'
            : `Published listing ${published}. It is available in the renter marketplace.`}
        </div>
      )}
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
        </>
      )}
    </div>
  );
}
