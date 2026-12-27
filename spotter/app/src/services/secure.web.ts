export const secureStorage = {
  getItem: async (k: string) => (typeof localStorage === 'undefined' ? null : localStorage.getItem(k)),
  setItem: async (k: string, v: string) => { if (typeof localStorage !== 'undefined') localStorage.setItem(k, v); },
  removeItem: async (k: string) => { if (typeof localStorage !== 'undefined') localStorage.removeItem(k); },
};
