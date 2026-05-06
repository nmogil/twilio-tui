import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export interface Contact {
  name: string;
  phone: string;
}

const CONFIG_DIR = join(homedir(), ".twilio-tui");
const CONTACTS_PATH = join(CONFIG_DIR, "contacts.json");

let cached: Contact[] | null = null;

function load(): Contact[] {
  if (cached) return cached;
  try {
    const raw = readFileSync(CONTACTS_PATH, "utf-8");
    cached = JSON.parse(raw) as Contact[];
  } catch {
    cached = [];
  }
  return cached;
}

function save(contacts: Contact[]): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(CONTACTS_PATH, JSON.stringify(contacts, null, 2) + "\n");
  cached = contacts;
}

export function listContacts(): Contact[] {
  return load();
}

export function findContact(phone: string): Contact | null {
  const normalized = phone.replace(/\s/g, "");
  return load().find((c) => c.phone === normalized) ?? null;
}

export function searchContacts(query: string): Contact[] {
  const lower = query.toLowerCase();
  return load().filter(
    (c) =>
      c.name.toLowerCase().includes(lower) ||
      c.phone.includes(lower)
  );
}

export function addContact(contact: Contact): void {
  const contacts = load().filter((c) => c.phone !== contact.phone);
  contacts.push(contact);
  contacts.sort((a, b) => a.name.localeCompare(b.name));
  save(contacts);
}

export function removeContact(phone: string): void {
  const contacts = load().filter((c) => c.phone !== phone);
  save(contacts);
}

export function displayName(phone: string): string {
  const contact = findContact(phone);
  return contact ? contact.name : phone;
}
