import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { ReactElement } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Database,
  Edit2,
  FolderPlus,
  Info,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  Settings2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import axios from "axios";
import { useProjects, useProjectConfigs } from "../hooks/queries";
import {
  useCreateConfig,
  useDeleteConfig,
  useRefreshCache,
  useUpdateConfig,
} from "../hooks/mutations";
import { useHealthStatus } from "../hooks/useHealthStatus";
import { extractErrorMessage } from "../api/client";
import { validateKey, validateProject, validateValue } from "../utils/validation";
import { detectLanguage } from "../utils/detectLanguage";
import { Button } from "../components/ui/Button";
import { Input, Textarea } from "../components/ui/Input";
import { Modal } from "../components/ui/Modal";
import { ErrorBanner } from "../components/ErrorBanner";
import { cn } from "../lib/utils";

const PAGE_SIZE = 12;

type ModalKind = "add" | "edit" | "delete" | "new-project" | null;

// TCC Config workspace. Single-screen replacement for the previous
// route-based pages: project sidebar on the left, filtered config list
// on the right, CRUD through modals. All state that should survive a
// refresh or be shareable lives in the query string (project, modal,
// configId, limit); form buffers are local.
export function TccConfigPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();

  const activeProject = searchParams.get("project") ?? "";
  const modal = searchParams.get("modal") as ModalKind;
  const configId = searchParams.get("configId") ?? "";
  const limit = Number(searchParams.get("limit") ?? PAGE_SIZE);

  const projects = useProjects();
  const configs = useProjectConfigs(activeProject);
  const health = useHealthStatus();
  const refresh = useRefreshCache();

  const create = useCreateConfig();
  const update = useUpdateConfig();
  const remove = useDeleteConfig();

  const [query, setQuery] = useState("");
  // useDeferredValue keeps the filter input snappy on long lists by
  // letting React render the input update immediately and re-running
  // the filter on the next tick. The fallback is non-trivial —
  // toLowerCase() over every config's value on every keystroke.
  const deferredQuery = useDeferredValue(query);
  const [form, setForm] = useState({ key: "", value: "" });
  const [newProject, setNewProject] = useState({
    project: "",
    key: "",
    value: "",
  });
  const [formError, setFormError] = useState<string | null>(null);

  const projectList = useMemo(
    () => projects.data ?? [],
    [projects.data],
  );

  // Land on the first project when the URL doesn't name one. A project
  // exists only while it has at least one config, so deleting the last
  // row drops it from the list while `?project=` still points at it —
  // fall back to the first surviving project in that case too. Waits
  // for the query to settle so it can't fire against a stale list.
  useEffect(() => {
    if (projects.isPending || projects.isError) return;
    if (projectList.length === 0) return;
    if (activeProject && projectList.some((p) => p.project === activeProject)) {
      return;
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("project", projectList[0].project);
        return next;
      },
      { replace: true },
    );
  }, [activeProject, projectList, projects.isPending, projects.isError, setSearchParams]);

  const filtered = useMemo(() => {
    const list = configs.data ?? [];
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.config_key.toLowerCase().includes(q) ||
        c.value.toLowerCase().includes(q),
    );
  }, [configs.data, deferredQuery]);

  const displayed = filtered.slice(0, limit);
  const hasMore = displayed.length < filtered.length;

  function updateParams(updates: Record<string, string | null>) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(updates)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  }

  function closeModal() {
    setForm({ key: "", value: "" });
    setNewProject({ project: "", key: "", value: "" });
    setFormError(null);
    updateParams({ modal: null, configId: null });
  }

  function openAdd() {
    setForm({ key: "", value: "" });
    setFormError(null);
    updateParams({ modal: "add", configId: null });
  }

  function openEdit(key: string) {
    const target = (configs.data ?? []).find((c) => c.config_key === key);
    setForm({ key, value: target?.value ?? "" });
    setFormError(null);
    updateParams({ modal: "edit", configId: key });
  }

  function openDelete(key: string) {
    setFormError(null);
    updateParams({ modal: "delete", configId: key });
  }

  function handleRefresh() {
    refresh.mutate(undefined, {
      onSuccess: () => toast.success("Cache refreshed"),
      onError: (err) =>
        toast.error(`Refresh failed: ${extractErrorMessage(err)}`),
    });
  }

  // 409 means the key already exists — point the user at Edit instead.
  function conflictMessage(err: unknown, key: string): string | null {
    return axios.isAxiosError(err) && err.response?.status === 409
      ? `A config named "${key}" already exists in this project.`
      : null;
  }

  // 404 means the row vanished between the user opening the modal and
  // submitting (e.g. deleted in another tab). Surface a friendlier
  // message than the default "Request failed with status code 404".
  function notFoundMessage(err: unknown): string | null {
    return axios.isAxiosError(err) && err.response?.status === 404
      ? "This config no longer exists. Refresh the list and try again."
      : null;
  }

  // The dialog closes as soon as a valid submit is pressed, so failed
  // requests are reported as toasts rather than inline form errors.
  function handleSaveConfig() {
    const keyError = validateKey(form.key);
    const valueError = validateValue(form.value);
    if (keyError || valueError) {
      setFormError(keyError ?? valueError);
      return;
    }

    // Snapshot the fields before closeModal() resets the form buffers.
    const key = form.key;
    const value = form.value;

    if (modal === "edit") {
      if (!activeProject || !configId) {
        setFormError("Missing project or config key. Refresh and retry.");
        return;
      }
      const target = configId;
      closeModal();
      update.mutate(
        { project: activeProject, key: target, body: { value } },
        {
          onSuccess: () => toast.success("Saved"),
          onError: (err) =>
            toast.error(
              notFoundMessage(err) ?? `Save failed: ${extractErrorMessage(err)}`,
            ),
        },
      );
      return;
    }

    if (!activeProject) {
      setFormError("Select a project before creating a config.");
      return;
    }
    const project = activeProject;
    closeModal();
    create.mutate(
      { project, key, body: { value } },
      {
        onSuccess: () => toast.success(`Created ${key}`),
        onError: (err) =>
          toast.error(
            conflictMessage(err, key) ??
              `Create failed: ${extractErrorMessage(err)}`,
          ),
      },
    );
  }

  function handleCreateProject() {
    const projectError = validateProject(newProject.project);
    const keyError = validateKey(newProject.key);
    const valueError = validateValue(newProject.value);
    if (projectError || keyError || valueError) {
      setFormError(projectError ?? keyError ?? valueError);
      return;
    }

    // Snapshot before closeModal() resets the buffers.
    const project = newProject.project;
    const key = newProject.key;
    const value = newProject.value;

    closeModal();
    updateParams({ project });
    create.mutate(
      { project, key, body: { value } },
      {
        onSuccess: () => toast.success(`Project ${project} initialized`),
        onError: (err) =>
          toast.error(
            conflictMessage(err, key) ??
              `Create failed: ${extractErrorMessage(err)}`,
          ),
      },
    );
  }

  function handleDelete() {
    if (!activeProject || !configId) {
      setFormError("Missing project or config key. Refresh and retry.");
      return;
    }
    const project = activeProject;
    const target = configId;
    closeModal();
    remove.mutate(
      { project, key: target },
      {
        onSuccess: () => toast.success(`Deleted ${target}`),
        onError: (err) =>
          toast.error(
            notFoundMessage(err) ?? `Delete failed: ${extractErrorMessage(err)}`,
          ),
      },
    );
  }

  const isEditing = modal === "edit";

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface md:flex-row">
      {/* Sidebar — projects */}
      <aside className="flex w-full shrink-0 flex-col border-b border-border bg-background md:w-64 md:border-b-0 md:border-r">
        <div className="flex items-center gap-2 p-5 text-ink">
          <Settings2 className="h-5 w-5 text-ink-secondary" aria-hidden="true" />
          <h1 className="font-display text-subhead font-bold">TCC CONFIG</h1>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-3">
          <div className="mb-3 flex items-center justify-between pl-2 pr-1">
            <span className="text-overline font-medium text-ink-secondary">
              Projects
            </span>
            <button
              type="button"
              onClick={() => updateParams({ modal: "new-project" })}
              className="rounded-md p-1 text-ink-secondary transition-colors hover:bg-primary/10 hover:text-primary focus:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/[0.12]"
              title="Add new project"
              aria-label="Add new project"
            >
              <FolderPlus className="h-4 w-4" />
            </button>
          </div>

          {projects.isPending ? (
            <p className="px-3 py-2 text-small text-neutral">Loading…</p>
          ) : projects.isError ? (
            <ErrorBanner
              message={`Failed to load projects: ${extractErrorMessage(projects.error)}`}
              onRetry={() => void projects.refetch()}
            />
          ) : projectList.length === 0 ? (
            <p className="px-3 py-2 text-small text-neutral">
              No projects yet.
            </p>
          ) : (
            projectList.map((p) => (
              <button
                key={p.project}
                type="button"
                onClick={() => updateParams({ project: p.project })}
                aria-current={activeProject === p.project}
                className={cn(
                  "flex w-full items-center gap-3 rounded-md border px-4 py-3 text-left transition-all duration-200",
                  activeProject === p.project
                    ? "border-primary/20 bg-primary/10 text-primary"
                    : "border-transparent text-ink-secondary hover:bg-ink/[0.04] hover:text-ink",
                )}
              >
                <Database className="h-4 w-4 opacity-70" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-medium">
                    {p.project}
                  </span>
                  <span className="mt-1 block text-overline opacity-70">
                    {p.config_count} {p.config_count === 1 ? "config" : "configs"}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>

        <div className="border-t border-border p-3">
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "flex items-center gap-2 text-caption",
                health.isError ? "text-neutral" : "text-ink-secondary",
              )}
              title={
                health.lastUpdatedAt
                  ? `Last updated ${new Date(health.lastUpdatedAt).toLocaleTimeString()}`
                  : "Never updated"
              }
            >
              {health.isError || health.isStale ? (
                <AlertTriangle
                  className={cn(
                    "h-3 w-3",
                    health.isError ? "text-error" : "text-warning",
                  )}
                  aria-hidden="true"
                />
              ) : null}
              {health.isError
                ? "Offline"
                : health.isStale
                  ? "Stale"
                  : `${health.data?.stats.projects_loaded ?? "—"} projects · ${health.data?.stats.cache_keys_total ?? "—"} keys`}
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={handleRefresh}
              disabled={refresh.isPending}
              aria-label="Refresh cache"
            >
              <RefreshCw
                className={cn("h-3 w-3", refresh.isPending && "animate-spin")}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        </div>
      </aside>

      {/* Main content — config list */}
      <section className="flex min-h-0 flex-1 flex-col bg-surface">
        <div className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
          <div className="max-w-md flex-1">
            <Input
              icon={<Search className="h-4 w-4" aria-hidden="true" />}
              placeholder="Filter configs by key or value..."
              aria-label={
                activeProject
                  ? `Filter configs in ${activeProject} by key or value`
                  : "Filter configs by key or value"
              }
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                // Reset pagination when the filter changes — the
                // current `limit` in the URL was set against the
                // pre-filter list and "View More" would otherwise
                // never appear for a search that shrinks the list.
                if (limit !== PAGE_SIZE) updateParams({ limit: null });
              }}
            />
          </div>
          <Button
            onClick={openAdd}
            disabled={!activeProject}
            className="flex-shrink-0 gap-2"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Add Config
          </Button>
        </div>

        <div className="flex-1 overflow-auto bg-background p-6">
          {configs.isError ? (
            <ErrorBanner
              message={`Failed to load configs: ${extractErrorMessage(configs.error)}`}
              onRetry={() => void configs.refetch()}
            />
          ) : null}

          {configs.isPending ? (
            <ul className="space-y-5" role="status" aria-label="Loading configs">
              {Array.from({ length: 6 }).map((_, i) => (
                <li
                  key={i}
                  className="h-[88px] animate-pulse rounded-xl border border-border bg-surface"
                />
              ))}
            </ul>
          ) : displayed.length === 0 ? (
            <div className="mx-auto mt-10 max-w-lg rounded-xl border border-dashed border-border bg-surface px-6 py-20 text-center text-ink-secondary">
              <Server className="mx-auto mb-4 h-12 w-12 text-neutral" aria-hidden="true" />
              <p className="font-display text-subhead font-bold text-ink">
                {query ? "No matching configs" : "No configurations found"}
              </p>
              <p className="mb-6 mt-2 text-body">
                {query
                  ? "Try a different key or value."
                  : "Add the first config to this project to get started."}
              </p>
              <Button variant="secondary" onClick={openAdd} className="gap-2">
                <Plus className="h-4 w-4" aria-hidden="true" /> Add Config
              </Button>
            </div>
          ) : (
            <div className="space-y-6 pb-8">
              <ul className="flex flex-col gap-5">
                {displayed.map((config) => (
                  <li
                    key={config.config_key}
                    className="group relative flex flex-col gap-4 overflow-hidden rounded-xl border border-border bg-surface p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-card md:flex-row md:items-start"
                  >
                    <div className="min-w-0 md:w-1/3 md:flex-none md:min-w-[200px]">
                      <button
                        type="button"
                        onClick={() => openEdit(config.config_key)}
                        className="break-all rounded-md text-left font-mono text-small font-normal text-ink hover:text-primary focus:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/[0.12]"
                      >
                        {config.config_key}
                      </button>
                    </div>

                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <div className="min-w-0 flex-1 rounded border border-border bg-background px-3 py-2">
                        <div className="max-h-32 overflow-y-auto break-all font-mono text-caption leading-relaxed text-ink">
                          {config.value}
                        </div>
                      </div>
                      <RowActions
                        configKey={config.config_key}
                        onEdit={openEdit}
                        onDelete={openDelete}
                      />
                    </div>
                  </li>
                ))}
              </ul>

              {hasMore ? (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="secondary"
                    onClick={() =>
                      updateParams({ limit: String(limit + PAGE_SIZE) })
                    }
                  >
                    View More Configs
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </section>

      {/* Add / Edit config */}
      <Modal
        isOpen={modal === "add" || modal === "edit"}
        onClose={closeModal}
        title={isEditing ? "Edit Configuration" : "Add Configuration"}
      >
        <div className="space-y-4 py-4">
          {formError ? (
            <p
              role="alert"
              className="rounded-md border border-error/30 bg-error/10 px-3 py-2 text-small text-error"
            >
              {formError}
            </p>
          ) : null}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="config-key"
                className="text-overline font-medium text-ink-secondary"
              >
                Key
              </label>
              {isEditing ? (
                <span className="text-caption text-neutral">
                  Key cannot be changed
                </span>
              ) : null}
            </div>
            <Input
              id="config-key"
              className="font-mono"
              value={form.key}
              readOnly={isEditing}
              aria-readonly={isEditing}
              onChange={(e) => setForm({ ...form, key: e.target.value })}
              placeholder="e.g. max_connections"
            />
          </div>
          <div className="space-y-2">
            <label
              htmlFor="config-value"
              className="text-overline font-medium text-ink-secondary"
            >
              Value
            </label>
            <Textarea
              id="config-value"
              className="min-h-[140px] font-mono"
              value={form.value}
              onChange={(e) => setForm({ ...form, value: e.target.value })}
              placeholder={`Value (${detectLanguage(form.value)})`}
              spellCheck={false}
            />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-3 border-t border-border pt-4">
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button
            onClick={handleSaveConfig}
            disabled={
              !form.key ||
              create.isPending ||
              update.isPending
            }
          >
            <Save className="mr-2 h-4 w-4" aria-hidden="true" />
            {isEditing ? "Save Changes" : "Create Config"}
          </Button>
        </div>
      </Modal>

      {/* New project — a project is implicit, created by its first config */}
      <Modal
        isOpen={modal === "new-project"}
        onClose={closeModal}
        title="New Project Namespace"
      >
        <div className="space-y-4 py-4">
          {formError ? (
            <p
              role="alert"
              className="rounded-md border border-error/30 bg-error/10 px-3 py-2 text-small text-error"
            >
              {formError}
            </p>
          ) : null}
          <div className="flex gap-3 rounded-lg border border-border bg-background p-3 text-body text-ink">
            <Info className="mt-1 h-5 w-5 flex-shrink-0 text-ink-secondary" aria-hidden="true" />
            <div>
              <p className="mb-1 font-medium">Projects are implicit namespaces.</p>
              <p className="leading-relaxed opacity-90">
                Configs are stored as{" "}
                <code className="rounded bg-surface px-1 font-mono text-caption">
                  project-key = value
                </code>
                , so a project exists once it has at least one config. Define
                the first key to create it.
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <label
              htmlFor="project-name"
              className="text-overline font-medium text-ink-secondary"
            >
              Project Name
            </label>
            <Input
              id="project-name"
              value={newProject.project}
              onChange={(e) =>
                setNewProject({ ...newProject, project: e.target.value })
              }
              placeholder="e.g. auth-service"
            />
          </div>

          <div className="mt-2 grid grid-cols-2 gap-4 border-t border-border pt-4">
            <div className="col-span-2 space-y-2">
              <label
                htmlFor="project-first-key"
                className="text-overline font-medium text-ink-secondary"
              >
                First Config Key
              </label>
              <Input
                id="project-first-key"
                className="font-mono"
                value={newProject.key}
                onChange={(e) =>
                  setNewProject({ ...newProject, key: e.target.value })
                }
                placeholder="e.g. port"
              />
            </div>
            <div className="col-span-2 space-y-2">
              <label
                htmlFor="project-first-value"
                className="text-overline font-medium text-ink-secondary"
              >
                Value
              </label>
              <Textarea
                id="project-first-value"
                className="min-h-[88px] font-mono"
                value={newProject.value}
                onChange={(e) =>
                  setNewProject({ ...newProject, value: e.target.value })
                }
                placeholder="Value"
                spellCheck={false}
              />
            </div>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-3 border-t border-border pt-4">
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button
            onClick={handleCreateProject}
            disabled={!newProject.project || !newProject.key || create.isPending}
          >
            <FolderPlus className="mr-2 h-4 w-4" aria-hidden="true" />
            Initialize Project
          </Button>
        </div>
      </Modal>

      {/* Delete confirmation */}
      <Modal
        isOpen={modal === "delete"}
        onClose={closeModal}
        title="Delete Configuration"
      >
        <div className="space-y-4 py-6">
          {formError ? (
            <p
              role="alert"
              className="rounded-md border border-error/30 bg-error/10 px-3 py-2 text-small text-error"
            >
              {formError}
            </p>
          ) : null}
          <p className="text-body text-ink-secondary">
            Delete{" "}
            <span className="font-mono text-ink">
              {configId}
            </span>{" "}
            from{" "}
            <span className="font-mono text-ink">{activeProject}</span>? This cannot be
            undone and might affect the running application.
          </p>
        </div>
        <div className="mt-4 flex justify-end gap-3 border-t border-border pt-4">
          <Button variant="secondary" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleDelete} disabled={remove.isPending}>
            <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
            Delete Config
          </Button>
        </div>
      </Modal>
    </div>
  );
}

interface RowActionsProps {
  configKey: string;
  onEdit: (key: string) => void;
  onDelete: (key: string) => void;
}

// Always visible on touch, hover-revealed from md up — hover-only
// actions are unreachable on a phone.
function RowActions({
  configKey,
  onEdit,
  onDelete,
}: RowActionsProps): ReactElement {
  return (
    <div className="flex shrink-0 items-center gap-1 md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-within:opacity-100">
      <Button
        size="sm"
        variant="ghost"
        onClick={() => onEdit(configKey)}
        aria-label={`Edit ${configKey}`}
        className="h-8 w-8 rounded-md border border-border bg-surface p-0 text-ink-secondary hover:border-primary/30 hover:text-primary md:border-transparent md:bg-transparent"
      >
        <Edit2 className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => onDelete(configKey)}
        aria-label={`Delete ${configKey}`}
        className="h-8 w-8 rounded-md border border-border bg-surface p-0 text-ink-secondary hover:border-error/30 hover:text-error md:border-transparent md:bg-transparent"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}