export const LIBELLES_ROLES: Record<string, string> = {
    super_admin: 'Super admin',
    admin: 'Admin',
    chef_gare: 'Chef de gare',
    agent: 'Agent',
};
export const libelleRole = (role: string): string => LIBELLES_ROLES[role] ?? role;
