// Users are mocked (the assignment asks for no auth or user management).
// The selected demo user's id is sent to the API as X-User-Id.
export type DemoUser = { id: string; name: string; flag: string };

export const DEMO_USERS: DemoUser[] = [
  { id: 'emma.johnson', name: 'Emma Johnson', flag: '🇺🇸' },
  { id: 'aarav.sharma', name: 'Aarav Sharma', flag: '🇳🇵' },
  { id: 'oliver.smith', name: 'Oliver Smith', flag: '🇬🇧' },
  { id: 'kenji.tanaka', name: 'Kenji Tanaka', flag: '🇯🇵' },
  { id: 'sophie.martin', name: 'Sophie Martin', flag: '🇫🇷' },
  { id: 'lucas.silva', name: 'Lucas Silva', flag: '🇧🇷' },
  { id: 'amara.okafor', name: 'Amara Okafor', flag: '🇳🇬' },
];

// Per tab (sessionStorage), so two tabs can be two different users when testing a race.
const STORAGE_KEY = 'currentUser';

export function getCurrentUser(): DemoUser {
  const id = sessionStorage.getItem(STORAGE_KEY);
  return DEMO_USERS.find((user) => user.id === id) ?? DEMO_USERS[0]!;
}

export function setCurrentUser(id: string) {
  sessionStorage.setItem(STORAGE_KEY, id);
}
