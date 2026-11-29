/** fetch for the app's own API: a 401 means the session ended, so go to sign-in. */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  if (response.status === 401) {
    window.location.assign("/sign-in");
  }
  return response;
}
