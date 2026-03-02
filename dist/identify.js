"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.identify = identify;
const db_1 = __importDefault(require("./db"));
function identify(req) {
    const { email, phoneNumber } = req;
    if (!email && !phoneNumber) {
        throw new Error("At least one of email or phoneNumber must be provided");
    }
    // Step 1: Find all contacts matching email OR phone
    const matchingContacts = findMatchingContacts(email, phoneNumber);
    // Step 2: If no matches, create new primary contact
    if (matchingContacts.length === 0) {
        const newContact = createContact(email ?? null, phoneNumber ?? null, null, "primary");
        return buildResponse([newContact]);
    }
    // Step 3: Gather all linked contacts (full cluster for each match)
    const allContacts = getAllLinkedContacts(matchingContacts);
    // Step 4: Determine the true primary (oldest createdAt)
    const primaries = allContacts.filter(c => c.linkPrecedence === "primary");
    primaries.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const truePrimary = primaries[0];
    // Step 5: If multiple primaries found, demote newer ones to secondary
    for (const p of primaries.slice(1)) {
        db_1.default.prepare(`
      UPDATE Contact SET linkedId = ?, linkPrecedence = 'secondary', updatedAt = datetime('now')
      WHERE id = ?
    `).run(truePrimary.id, p.id);
        // Also re-link all secondaries of the demoted primary
        db_1.default.prepare(`
      UPDATE Contact SET linkedId = ?, updatedAt = datetime('now')
      WHERE linkedId = ? AND id != ?
    `).run(truePrimary.id, p.id, truePrimary.id);
    }
    // Step 6: Refresh all contacts after possible updates
    const refreshed = getAllContactsForPrimary(truePrimary.id);
    // Step 7: Check if the incoming request has new info not seen before
    const existingEmails = new Set(refreshed.map(c => c.email).filter(Boolean));
    const existingPhones = new Set(refreshed.map(c => c.phoneNumber).filter(Boolean));
    const hasNewEmail = email && !existingEmails.has(email);
    const hasNewPhone = phoneNumber && !existingPhones.has(phoneNumber);
    if (hasNewEmail || hasNewPhone) {
        createContact(email ?? null, phoneNumber ?? null, truePrimary.id, "secondary");
    }
    // Step 8: Final fetch and respond
    const finalContacts = getAllContactsForPrimary(truePrimary.id);
    return buildResponse(finalContacts);
}
function findMatchingContacts(email, phoneNumber) {
    const conditions = [];
    const params = [];
    if (email) {
        conditions.push("email = ?");
        params.push(email);
    }
    if (phoneNumber) {
        conditions.push("phoneNumber = ?");
        params.push(phoneNumber);
    }
    if (conditions.length === 0)
        return [];
    return db_1.default.prepare(`
    SELECT * FROM Contact WHERE (${conditions.join(" OR ")}) AND deletedAt IS NULL
  `).all(...params);
}
function getAllLinkedContacts(contacts) {
    const visited = new Set();
    const result = [];
    const queue = [...contacts];
    while (queue.length > 0) {
        const c = queue.shift();
        if (visited.has(c.id))
            continue;
        visited.add(c.id);
        result.push(c);
        // Get the root primary
        const rootId = c.linkPrecedence === "primary" ? c.id : c.linkedId;
        // Get all contacts in this cluster
        const cluster = db_1.default.prepare(`
      SELECT * FROM Contact 
      WHERE (id = ? OR linkedId = ?) AND deletedAt IS NULL
    `).all(rootId, rootId);
        for (const cc of cluster) {
            if (!visited.has(cc.id))
                queue.push(cc);
        }
    }
    return result;
}
function getAllContactsForPrimary(primaryId) {
    return db_1.default.prepare(`
    SELECT * FROM Contact 
    WHERE (id = ? OR linkedId = ?) AND deletedAt IS NULL
    ORDER BY createdAt ASC
  `).all(primaryId, primaryId);
}
function createContact(email, phoneNumber, linkedId, linkPrecedence) {
    const result = db_1.default.prepare(`
    INSERT INTO Contact (email, phoneNumber, linkedId, linkPrecedence, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
  `).run(email, phoneNumber, linkedId, linkPrecedence);
    return db_1.default.prepare(`SELECT * FROM Contact WHERE id = ?`).get(result.lastInsertRowid);
}
function buildResponse(contacts) {
    const primary = contacts.find(c => c.linkPrecedence === "primary");
    const secondaries = contacts.filter(c => c.linkPrecedence === "secondary");
    const emails = [];
    const phones = [];
    // Primary values go first
    if (primary.email)
        emails.push(primary.email);
    if (primary.phoneNumber)
        phones.push(primary.phoneNumber);
    for (const s of secondaries) {
        if (s.email && !emails.includes(s.email))
            emails.push(s.email);
        if (s.phoneNumber && !phones.includes(s.phoneNumber))
            phones.push(s.phoneNumber);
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
