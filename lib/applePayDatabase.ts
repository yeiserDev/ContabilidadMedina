import { google } from "googleapis";

let serviceClient: InstanceType<typeof google.auth.JWT> | undefined;

function serviceAccount() {
  const value = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!value) return null;
  try {
    const account = JSON.parse(value.startsWith("{") ? value : Buffer.from(value, "base64").toString("utf8"));
    if (account.project_id !== process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
      || typeof account.client_email !== "string" || typeof account.private_key !== "string") return null;
    return { email: account.client_email as string, key: account.private_key as string };
  } catch {
    return null;
  }
}

export function applePayDatabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL && serviceAccount());
}

async function getServiceToken() {
  if (!serviceClient) {
    const account = serviceAccount();
    if (!account) throw new Error("Firebase service account unavailable");
    serviceClient = new google.auth.JWT({
      ...account,
      scopes: ["https://www.googleapis.com/auth/firebase.database", "https://www.googleapis.com/auth/userinfo.email"],
    });
  }
  const { token } = await serviceClient.getAccessToken();
  if (!token) throw new Error("Firebase access token unavailable");
  return token;
}

export async function applePayDatabase(path: string, options: RequestInit = {}, userToken?: string) {
  const baseUrl = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;
  if (!baseUrl) throw new Error("Firebase database URL unavailable");
  const url = new URL(`/contacontrol${path}.json`, baseUrl);
  const headers = new Headers(options.headers);
  if (userToken) url.searchParams.set("auth", userToken);
  else headers.set("Authorization", `Bearer ${await getServiceToken()}`);
  if (options.body) headers.set("Content-Type", "application/json");
  return fetch(url, { ...options, headers, cache: "no-store", signal: AbortSignal.timeout(7000) });
}
