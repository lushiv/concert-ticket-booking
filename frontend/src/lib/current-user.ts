// Users are mocked (the assignment needs no auth). The chosen user is sent as X-User-Id.
export const MOCK_USERS = ['alice', 'bob', 'charlie'] as const;

const STORAGE_KEY = 'currentUser';

export function getCurrentUser(): string {
  return localStorage.getItem(STORAGE_KEY) ?? MOCK_USERS[0];
}

export function setCurrentUser(user: string) {
  localStorage.setItem(STORAGE_KEY, user);
}
