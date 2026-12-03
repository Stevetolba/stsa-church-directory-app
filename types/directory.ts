import type { Campus } from "./profile";

// ADR-0037: everything the adult-member directory shows. No birth date,
// address, notes or household.
export interface AdultMember {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone_number?: string;
  campuses: Campus[];
}

export interface AdultDirectoryResponse {
  members: AdultMember[];
  total: number;
  page: number;
  pageSize: number;
}
