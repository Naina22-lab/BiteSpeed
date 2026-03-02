import db from "./db";

interface Contact {
  id: number;
  phoneNumber: string | null;
  email: string | null;
  linkedId: number | null;
  linkPrecedence: "primary" | "secondary";
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

interface IdentifyRequest {
  email?: string | null;
  phoneNumber?: string | null;
}

interface IdentifyResponse {
  contact: {
    primaryContatctId: number;
    emails: string[];
    phoneNumbers: string[];
    secondaryContactIds: number[];
  };
}

export function identify(req: IdentifyRequest): IdentifyResponse {
  const { email, phoneNumber } = req;

  if (!email && !phoneNumber) {
    throw new Error("At least one of email or phoneNumber must be provided");
  }

  // Find all contacts matching email OR phone
  const matchingContacts = findMatchingContacts(email, phoneNumber);

  // If no matches, create new primary contact
  if (matchingContacts.length === 0) {
    const newContact = createContact(email ?? null, phoneNumber ?? null, null, "primary");
    return buildResponse([newContact]);
  }

  
  const allContacts = getAllLinkedContacts(matchingContacts);

  
  const primaries = allContacts.filter(c => c.linkPrecedence === "primary");
  primaries.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const truePrimary = primaries[0];

  for (const p of primaries.slice(1)) {
    db.prepare(`
      UPDATE Contact SET linkedId = ?, linkPrecedence = 'secondary', updatedAt = datetime('now')
      WHERE id = ?
    `).run(truePrimary.id, p.id);

    db.prepare(`
      UPDATE Contact SET linkedId = ?, updatedAt = datetime('now')
      WHERE linkedId = ? AND id != ?
    `).run(truePrimary.id, p.id, truePrimary.id);
  }

  //  Refresh all contacts
  const refreshed = getAllContactsForPrimary(truePrimary.id);


  const existingEmails = new Set(refreshed.map(c => c.email).filter(Boolean));
  const existingPhones = new Set(refreshed.map(c => c.phoneNumber).filter(Boolean));

  const hasNewEmail = email && !existingEmails.has(email);
  const hasNewPhone = phoneNumber && !existingPhones.has(phoneNumber);

  if (hasNewEmail || hasNewPhone) {
    createContact(
      email ?? null,
      phoneNumber ?? null,
      truePrimary.id,
      "secondary"
    );
  }
  // Final fetch and respond
  const finalContacts = getAllContactsForPrimary(truePrimary.id);
  return buildResponse(finalContacts);
}

function findMatchingContacts(email?: string | null, phoneNumber?: string | null): Contact[] {
  const conditions: string[] = [];
  const params: (string | null)[] = [];

  if (email) {
    conditions.push("email = ?");
    params.push(email);
  }
  if (phoneNumber) {
    conditions.push("phoneNumber = ?");
    params.push(phoneNumber);
  }

  if (conditions.length === 0) return [];

  return db.prepare(`
    SELECT * FROM Contact WHERE (${conditions.join(" OR ")}) AND deletedAt IS NULL
  `).all(...params) as Contact[];
}

function getAllLinkedContacts(contacts: Contact[]): Contact[] {
  const visited = new Set<number>();
  const result: Contact[] = [];

  const queue = [...contacts];
  while (queue.length > 0) {
    const c = queue.shift()!;
    if (visited.has(c.id)) continue;
    visited.add(c.id);
    result.push(c);

    const rootId = c.linkPrecedence === "primary" ? c.id : c.linkedId!;

    const cluster = db.prepare(`
      SELECT * FROM Contact 
      WHERE (id = ? OR linkedId = ?) AND deletedAt IS NULL
    `).all(rootId, rootId) as Contact[];

    for (const cc of cluster) {
      if (!visited.has(cc.id)) queue.push(cc);
    }
  }

  return result;
}

function getAllContactsForPrimary(primaryId: number): Contact[] {
  return db.prepare(`
    SELECT * FROM Contact 
    WHERE (id = ? OR linkedId = ?) AND deletedAt IS NULL
    ORDER BY createdAt ASC
  `).all(primaryId, primaryId) as Contact[];
}

function createContact(
  email: string | null,
  phoneNumber: string | null,
  linkedId: number | null,
  linkPrecedence: "primary" | "secondary"
): Contact {
  const result = db.prepare(`
    INSERT INTO Contact (email, phoneNumber, linkedId, linkPrecedence, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
  `).run(email, phoneNumber, linkedId, linkPrecedence);

  return db.prepare(`SELECT * FROM Contact WHERE id = ?`).get(result.lastInsertRowid) as Contact;
}

function buildResponse(contacts: Contact[]): IdentifyResponse {
  const primary = contacts.find(c => c.linkPrecedence === "primary")!;
  const secondaries = contacts.filter(c => c.linkPrecedence === "secondary");

  const emails: string[] = [];
  const phones: string[] = [];

  if (primary.email) emails.push(primary.email);
  if (primary.phoneNumber) phones.push(primary.phoneNumber);

  for (const s of secondaries) {
    if (s.email && !emails.includes(s.email)) emails.push(s.email);
    if (s.phoneNumber && !phones.includes(s.phoneNumber)) phones.push(s.phoneNumber);
  }

  return {
    contact: {
      primaryContatctId: primary.id,
      emails,
      phoneNumbers: phones,
      secondaryContactIds: secondaries.map(s => s.id),
    },
  };
}