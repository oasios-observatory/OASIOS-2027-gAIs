import { auditFile } from "../server/snapshotAudit.ts";

const [source, destination, ...extra] = process.argv.slice(2);
try {
  if (!source || extra.length) throw Error("Usage: npm run snapshot -- SOURCE [NEW_COPY]");
  const result = auditFile(source, destination);
  console.log(JSON.stringify(result, null, 2));
  if (result.issues.length) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid snapshot JSON" : (error as Error).message);
  process.exitCode = 1;
}
