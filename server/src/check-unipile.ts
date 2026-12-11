import {
  createUnipileClient,
  UnipileError,
} from "./integrations/unipile/client.js";

try {
  const accounts = await createUnipileClient().listAccounts();
  console.log(`Credentials accepted. Accessible accounts: ${accounts.length}.`);
  for (const account of accounts)
    console.log(`  ${account.provider} (${account.status})`);
  const expected = process.env.UNIPILE_EXPECTED_GOOGLE_ACCOUNT_ID;
  if (expected) {
    const found = accounts.some(
      (account) => account.provider === "google" && account.id === expected,
    );
    console.log(
      `Expected development Google account: ${found ? "accessible" : "inaccessible"}.`,
    );
    if (!found) process.exitCode = 1;
  } else {
    console.log(
      "Set UNIPILE_EXPECTED_GOOGLE_ACCOUNT_ID to verify a specific development account.",
    );
  }
} catch (error) {
  console.error(
    error instanceof UnipileError
      ? error.message
      : "Unipile diagnostic failed.",
  );
  process.exitCode = 1;
}
