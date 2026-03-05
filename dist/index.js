"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const client_1 = require("@prisma/client");
const prisma = new client_1.PrismaClient();
const app = (0, express_1.default)();
app.use(express_1.default.json());
app.post('/identify', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { email, phoneNumber } = req.body;
    if (!email && !phoneNumber) {
        return res.status(400).json({ error: 'Email or phoneNumber is required' });
    }
    try {
        // 1. Find all matching contacts
        const matchingContacts = yield prisma.contact.findMany({
            where: {
                OR: [
                    { email: email ? email : undefined },
                    { phoneNumber: phoneNumber ? String(phoneNumber) : undefined }
                ]
            }
        });
        if (matchingContacts.length === 0) {
            // Branch 1: No Matches -> Create new primary
            const newContact = yield prisma.contact.create({
                data: {
                    email: email || null,
                    phoneNumber: phoneNumber ? String(phoneNumber) : null,
                    linkPrecedence: 'primary'
                }
            });
            return res.status(200).json({
                contact: {
                    primaryContatctId: newContact.id,
                    emails: newContact.email ? [newContact.email] : [],
                    phoneNumbers: newContact.phoneNumber ? [newContact.phoneNumber] : [],
                    secondaryContactIds: []
                }
            });
        }
        // Branch 2: Matches Found
        // Find all unique primary IDs involved in this match cluster
        const primaryIds = new Set();
        for (const contact of matchingContacts) {
            if (contact.linkPrecedence === 'primary') {
                primaryIds.add(contact.id);
            }
            else if (contact.linkedId) {
                primaryIds.add(contact.linkedId);
            }
        }
        // Fetch all related contacts (the entire tree(s) for these primary IDs)
        const allRelatedContacts = yield prisma.contact.findMany({
            where: {
                OR: [
                    ...Array.from(primaryIds).map(id => ({ id })),
                    ...Array.from(primaryIds).map(linkedId => ({ linkedId }))
                ]
            },
            orderBy: { createdAt: 'asc' }
        });
        // Identify the oldest primary contact which will remain the root primary
        let oldestPrimary = null;
        const secondaryContacts = [];
        for (const contact of allRelatedContacts) {
            if (contact.linkPrecedence === 'primary') {
                if (!oldestPrimary) {
                    oldestPrimary = contact;
                }
                else {
                    // We found a newer primary, it needs to be demoted to secondary
                    yield prisma.contact.update({
                        where: { id: contact.id },
                        data: { linkPrecedence: 'secondary', linkedId: oldestPrimary.id }
                    });
                    secondaryContacts.push(Object.assign(Object.assign({}, contact), { linkPrecedence: 'secondary', linkedId: oldestPrimary.id }));
                    continue;
                }
            }
            if (contact.linkPrecedence === 'secondary' && oldestPrimary) {
                // Ensure existing secondary contacts point to the correct oldest primary if they didn't already
                if (contact.linkedId !== oldestPrimary.id) {
                    yield prisma.contact.update({
                        where: { id: contact.id },
                        data: { linkedId: oldestPrimary.id }
                    });
                    secondaryContacts.push(Object.assign(Object.assign({}, contact), { linkedId: oldestPrimary.id }));
                }
                else {
                    secondaryContacts.push(contact);
                }
            }
        }
        if (!oldestPrimary) {
            return res.status(500).json({ error: 'Data integrity error: No primary contact found in cluster' });
        }
        // Check if the incoming request introduces new information (new email or new phone)
        const incomingEmailStr = email ? email : null;
        const incomingPhoneStr = phoneNumber ? String(phoneNumber) : null;
        // Check if an exact match exists for *both* email and phone in the *entire cluster*
        // If it only has email, check if email exists. If only phone, check if phone exists.
        // If it has BOTH, check if BOTH exist on ANY individual row, OR if they exist across multiple rows.
        // The requirement says: "If a request comes with *new* information, create a secondary contact".
        // A request has new information if the `email` provided is NOT in the cluster, OR the `phoneNumber` provided is NOT in the cluster.
        const clusterEmails = new Set(allRelatedContacts.map(c => c.email).filter(e => e !== null));
        const clusterPhones = new Set(allRelatedContacts.map(c => c.phoneNumber).filter(p => p !== null));
        let isNewInformation = false;
        // If the request provides an email, and it's NOT in the cluster -> New!
        if (incomingEmailStr && !clusterEmails.has(incomingEmailStr)) {
            isNewInformation = true;
        }
        // If the request provides a phone, and it's NOT in the cluster -> New!
        if (incomingPhoneStr && !clusterPhones.has(incomingPhoneStr)) {
            isNewInformation = true;
        }
        if (isNewInformation) {
            const newSecondary = yield prisma.contact.create({
                data: {
                    email: incomingEmailStr,
                    phoneNumber: incomingPhoneStr,
                    linkPrecedence: 'secondary',
                    linkedId: oldestPrimary.id
                }
            });
            secondaryContacts.push(newSecondary);
        }
        // Format response
        // Ensure primary's info is first in the array
        const emailsSet = new Set();
        const phonesSet = new Set();
        if (oldestPrimary.email)
            emailsSet.add(oldestPrimary.email);
        if (oldestPrimary.phoneNumber)
            phonesSet.add(oldestPrimary.phoneNumber);
        for (const sc of secondaryContacts) {
            if (sc.email)
                emailsSet.add(sc.email);
            if (sc.phoneNumber)
                phonesSet.add(sc.phoneNumber);
        }
        return res.status(200).json({
            contact: {
                primaryContatctId: oldestPrimary.id,
                emails: Array.from(emailsSet),
                phoneNumbers: Array.from(phonesSet),
                secondaryContactIds: secondaryContacts.map(sc => sc.id)
            }
        });
    }
    catch (error) {
        console.error('Error processing /identify', error);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
}));
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
