/**
 * The status panel, drawn above the day because both facts are about the
 * repository and worth meeting on arrival. No button: Submit already rebuilds,
 * and the editor commits after reading the diff in their own terminal.
 */

import {
  WRITTEN_GROUPS,
  type EditorStatus,
  type WrittenFileStatus,
  type WrittenGroup,
} from "./status.ts";

export function StatusView({ status, error }: { status: EditorStatus | null; error: string | null }) {
  return (
    <section className="editor-status">
      {error !== null && <p className="editor-write-failed">{error}</p>}

      {status === null ? (
        <p className="editor-muted">Reading the repository’s state…</p>
      ) : (
        <>
          <IndexLine status={status} />
          <div className="editor-status-files">
            {WRITTEN_GROUPS.map((group) => (
              <WrittenFiles
                key={group.title}
                group={group}
                files={status.written.filter((file) => group.paths.includes(file.path))}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * Each stale reason is said differently because each has a different remedy:
 * `input-newer` names the file that settled it, and Submit's rebuild cannot fix
 * `no-artifact` or `missing-input`.
 */
function IndexLine({ status }: { status: EditorStatus }) {
  const { stale, reason, input } = status.index;

  if (!stale) {
    return (
      <p className="editor-status-index editor-status-fresh">
        <strong>Rhyme Index is current.</strong> The figures on this day are the built artifact’s.
      </p>
    );
  }

  return (
    <p className="editor-status-index editor-status-stale">
      <strong>Rhyme Index is stale.</strong>{" "}
      {reason === "no-artifact" ? (
        <>
          No index has been built in <code>dist-data/</code> at all. Run{" "}
          <code>npm run build:index</code> — until it has, no day can be read.
        </>
      ) : reason === "missing-input" ? (
        <>
          The build needs <code>{input}</code> and it is not there. Submit’s rebuild cannot supply
          it; see the pinned sources in <code>data/</code>.
        </>
      ) : (
        <>
          <code>{input}</code> has changed since the artifact was built, so this day is being read
          off an index that predates it. Submit folds it in.
        </>
      )}
    </p>
  );
}

/** One group of written files: the heading is the act, the paths what it writes. */
function WrittenFiles({ group, files }: { group: WrittenGroup; files: WrittenFileStatus[] }) {
  return (
    <div className="editor-status-group">
      <h3>{group.title}</h3>
      <p className="editor-muted">{group.blurb}</p>
      <ul>
        {files.map((file) => (
          <li key={file.path} className={`editor-status-file editor-status-${file.state}`}>
            <code>{file.path}</code> — <FileState state={file.state} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One file's state. `unknown` says what it does not know, never "nothing to commit". */
function FileState({ state }: { state: WrittenFileStatus["state"] }) {
  switch (state) {
    case "clean":
      return <>committed — nothing waiting.</>;
    case "uncommitted":
      return (
        <>
          <strong>uncommitted changes.</strong> Read the diff and commit before deploying.
        </>
      );
    case "ignored":
      return (
        <>
          <strong>ignored by git</strong> — a rule in <code>.gitignore</code> matches it, so no{" "}
          <code>git add</code> will ever take it and this work cannot be committed at all.
        </>
      );
    case "absent":
      return <>not written yet.</>;
    case "unknown":
      return (
        <>
          <strong>unknown</strong> — git could not be asked, so this may or may not be committed.
        </>
      );
    default: {
      const exhaustive: never = state;
      throw new Error(`unreachable file state: ${String(exhaustive)}`);
    }
  }
}
