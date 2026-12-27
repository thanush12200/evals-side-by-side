"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DEFAULT_SETTINGS, type Effort, type ModelInfo, type Settings } from "@/core/types";
import { PROVIDERS, providerById } from "@/providers";
import { teachDemo } from "@/providers/demo";
import type { Target } from "@/runner";
import { BUILTIN_SUITES } from "@/suites/builtin";
import { parseSuiteCsv, parseSuiteJson, SuiteError } from "@/suites/parse";
import { describeExpectation, describeStart } from "@/suites/describe";
import type { Suite } from "@/suites/types";
import { count } from "./format";

export const field = "h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

const EXAMPLE = `{
  "name": "My test set",
  "system": "Answer in one word.",
  "cases": [
    { "input": "What colour is the sky on a clear day?", "check": { "type": "exact", "value": "blue" } },
    { "input": "Name the capital of Karnataka.", "check": { "type": "any_of", "values": ["Bengaluru", "Bangalore"] } }
  ]
}`;

const keyName = (providerId: string) => `evals.key.${providerId}`;

function StepTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 font-semibold">
      <span className="grid size-6 place-items-center rounded-full bg-primary text-xs text-primary-foreground">{n}</span>
      {children}
    </h2>
  );
}

interface Props {
  suite: Suite;
  onSuite: (s: Suite) => void;
  targets: Target[];
  onTargets: (t: Target[]) => void;
  shared: Settings;
  disabled: boolean;
}

export function Setup({ suite, onSuite, targets, onTargets, shared, disabled }: Props) {
  const [pasting, setPasting] = useState(false);
  const [preview, setPreview] = useState(false);
  const [text, setText] = useState("");
  const [suiteError, setSuiteError] = useState<string | null>(null);

  const [providerId, setProviderId] = useState("demo");
  const [key, setKey] = useState("");
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelId, setModelId] = useState("");
  const [effort, setEffort] = useState<Effort | "">("");
  const [loading, setLoading] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);

  const provider = providerById(providerId)!;
  const builtin = BUILTIN_SUITES.some((s) => s.id === suite.id);

  useEffect(() => {
    if (provider.needsKey) return;
    provider.listModels(undefined).then((m) => {
      setModels(m);
      setModelId(m[0]?.id ?? "");
    });
  }, [provider]);

  const chooseProvider = (id: string) => {
    setProviderId(id);
    setModels([]);
    setModelId("");
    setModelError(null);
    setEffort("");
    setKey(window.sessionStorage.getItem(keyName(id)) ?? "");
  };

  const connect = async () => {
    setLoading(true);
    setModelError(null);
    try {
      const list = await provider.listModels(key.trim());
      // Kept only once the provider has accepted it, only in this tab, and never sent anywhere else.
      window.sessionStorage.setItem(keyName(providerId), key.trim());
      setModels(list);
      setModelId("");
      if (list.length === 0) setModelError("The provider accepted the key but listed no chat models.");
    } catch (err) {
      setModels([]);
      const message = err instanceof Error ? err.message : String(err);
      setModelError(
        err instanceof TypeError
          ? `Could not reach ${provider.host} from the browser. This provider may not allow calls from a web page.`
          : message,
      );
    } finally {
      setLoading(false);
    }
  };

  const addModel = () => {
    const typed = modelId.trim();
    const info = models.find((m) => m.id === typed) ?? (typed ? { id: typed, label: typed } : undefined);
    if (!info) return;
    const settings: Settings = { ...shared, ...(effort ? { effort } : {}) };
    const id = `${provider.id}/${info.id}${effort ? `@${effort}` : ""}`;
    if (targets.some((t) => t.id === id)) {
      setModelError("That model is already in the list with the same effort.");
      return;
    }
    setModelError(null);
    onTargets([
      ...targets,
      {
        id,
        provider,
        model: info.id,
        label: `${info.label}${effort ? `, ${effort} effort` : ""}`,
        key: provider.needsKey ? key.trim() : undefined,
        price: info.price,
        settings,
      },
    ]);
  };

  const usePasted = () => {
    try {
      const parsed = text.trimStart().startsWith("{") ? parseSuiteJson(text) : parseSuiteCsv(text);
      teachDemo(parsed.cases);
      setSuiteError(null);
      onSuite(parsed);
      setPasting(false);
    } catch (err) {
      setSuiteError(err instanceof SuiteError ? err.message : "Could not read this test set.");
    }
  };

  return (
    <section className="grid gap-8 rounded-xl border p-5 md:grid-cols-2">
      <div className="grid content-start gap-3">
        <StepTitle n={1}>Pick a test set</StepTitle>
        <p className="text-sm text-muted-foreground">A test set is a list of questions, each with a way to check the answer.</p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Test set"
            className={`${field} max-w-64`}
            disabled={disabled}
            value={builtin ? suite.id : "custom"}
            onChange={(e) => {
              const s = BUILTIN_SUITES.find((b) => b.id === e.target.value);
              if (s) onSuite(s);
            }}
          >
            {BUILTIN_SUITES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({count(s.cases.length, "case")})
              </option>
            ))}
            {!builtin && (
              <option value="custom">
                {suite.name} ({count(suite.cases.length, "case")})
              </option>
            )}
          </select>
          <Button type="button" variant="outline" size="sm" onClick={() => setPreview(!preview)} aria-expanded={preview}>
            {preview ? "Hide cases" : "See the cases"}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setPasting(!pasting)} aria-expanded={pasting}>
            {pasting ? "Cancel" : "Use my own"}
          </Button>
        </div>
        {suite.description && <p className="text-sm">{suite.description}</p>}
        {suite.cases.length < 30 && (
          <p className="text-xs text-muted-foreground">
            With {count(suite.cases.length, "case")}, only large gaps between models will show as real. More cases give a sharper result.
          </p>
        )}
        {preview && (
          <ol className="max-h-64 overflow-y-auto rounded-md border text-sm">
            {suite.cases.map((c, i) => (
              <li key={c.id} className="grid gap-0.5 border-b px-3 py-2 last:border-0">
                <span>
                  {i + 1}. {c.input}
                </span>
                <span className="font-mono text-xs text-muted-foreground">{describeStart(c)}</span>
                <span className="font-mono text-xs text-muted-foreground">Expected: {describeExpectation(c)}</span>
              </li>
            ))}
          </ol>
        )}
        {pasting && (
          <div className="grid gap-2">
            <label htmlFor="own-suite" className="text-sm font-medium">
              Paste your test set
            </label>
            <textarea
              id="own-suite"
              className="min-h-48 rounded-md border bg-background p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder={EXAMPLE}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              JSON like the example, or a spreadsheet saved as CSV with <code>input</code> and <code>expected</code> columns.
              Checks: exact, contains, any_of, regex, json. Cases with tools or baskets are JSON only. Your test set stays in this browser.
            </p>
            {suiteError && (
              <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
                {suiteError}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="button" size="sm" onClick={usePasted} disabled={!text.trim()}>
                Use this test set
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setText(EXAMPLE)}>
                Fill in the example
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="grid content-start gap-3">
        <StepTitle n={2}>Choose models to compare</StepTitle>
        <p className="text-sm text-muted-foreground">
          {provider.needsKey
            ? `Paste your ${provider.label} API key to list its models. Calls are billed to your account by ${provider.label}.`
            : "These three are scripted stand-ins, not real models. They let you see how the page works without a key."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="provider">
            Provider
          </label>
          <select id="provider" className={field} disabled={disabled} value={providerId} onChange={(e) => chooseProvider(e.target.value)}>
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          {provider.needsKey && (
            <>
              <input
                aria-label={`${provider.label} API key`}
                className={`${field} min-w-52 flex-1`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="API key"
                value={key}
                disabled={disabled}
                onChange={(e) => setKey(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && key.trim() && connect()}
              />
              <Button type="button" variant="outline" size="sm" disabled={disabled || loading || !key.trim()} onClick={connect}>
                {loading ? "Connecting…" : models.length ? "Reconnect" : "Connect"}
              </Button>
            </>
          )}
        </div>
        {provider.needsKey && (
          <p className="text-xs text-muted-foreground">
            The key goes from this tab straight to {provider.host}. It is never sent to this site and is forgotten when you
            close the tab.
          </p>
        )}
        {models.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Model"
              className={`${field} min-w-52 flex-1`}
              list="model-list"
              placeholder={`Search ${models.length} models`}
              value={modelId}
              disabled={disabled}
              onChange={(e) => setModelId(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addModel()}
            />
            <datalist id="model-list">
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </datalist>
            {provider.needsKey && (
              <select aria-label="Reasoning effort" className={field} value={effort} disabled={disabled} onChange={(e) => setEffort(e.target.value as Effort | "")}>
                <option value="">Default effort</option>
                <option value="low">Low effort</option>
                <option value="medium">Medium effort</option>
                <option value="high">High effort</option>
              </select>
            )}
            <Button type="button" size="sm" disabled={disabled || !modelId.trim()} onClick={addModel}>
              Add model
            </Button>
          </div>
        )}
        {modelError && (
          <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
            {modelError}
          </p>
        )}
        <div className="grid gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            {targets.length === 0 ? "No models chosen yet. Add at least one." : `Comparing ${targets.length}:`}
          </span>
          <ul className="flex flex-wrap gap-2">
            {targets.map((t) => (
              <li key={t.id} className="flex items-center gap-2 rounded-full border py-1 pl-3 pr-1 text-sm">
                {t.label}
                <button
                  type="button"
                  aria-label={`Remove ${t.label}`}
                  className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                  disabled={disabled}
                  onClick={() => onTargets(targets.filter((x) => x.id !== t.id))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export { DEFAULT_SETTINGS };
