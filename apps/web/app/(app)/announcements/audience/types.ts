/** A person who can be chosen for an announcement audience or an HR group. */
export interface Person {
  membershipId: string; name: string; department: string | null; designation: string | null;
  level: 'super' | 'hr' | 'employee'; levelLabel: string; workspace: string | null; employeeCode: string | null; email: string | null;
}

/** HR's own list of people, an audience for announcements. */
export interface Group { id: string; name: string; description: string; updatedAt: string; members: { membershipId: string; name: string | null }[] }
