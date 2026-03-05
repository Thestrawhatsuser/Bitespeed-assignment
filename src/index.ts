import express, { Request, Response } from 'express';
import { PrismaClient, Contact } from '@prisma/client';

const prisma = new PrismaClient();
const app = express();

app.use(express.json());

app.post('/identify', async (req: Request, res: Response): Promise<any> => {
  const { email, phoneNumber } = req.body;

  if (!email && !phoneNumber) {
    return res.status(400).json({ error: 'Email or phoneNumber is required' });
  }

  try {
    // 1. Find all matching contacts
    const matchingContacts = await prisma.contact.findMany({
      where: {
        OR: [
          { email: email ? email : undefined },
          { phoneNumber: phoneNumber ? String(phoneNumber) : undefined }
        ]
      }
    });

    if (matchingContacts.length === 0) {
      // Branch 1: No Matches -> Create new primary
      const newContact = await prisma.contact.create({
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
    const primaryIds = new Set<number>();
    for (const contact of matchingContacts) {
      if (contact.linkPrecedence === 'primary') {
        primaryIds.add(contact.id);
      } else if (contact.linkedId) {
        primaryIds.add(contact.linkedId);
      }
    }

    // Fetch all related contacts (the entire tree(s) for these primary IDs)
    const allRelatedContacts = await prisma.contact.findMany({
      where: {
        OR: [
          ...Array.from(primaryIds).map(id => ({ id })),
          ...Array.from(primaryIds).map(linkedId => ({ linkedId }))
        ]
      },
      orderBy: { createdAt: 'asc' }
    });

    // Identify the oldest primary contact which will remain the root primary
    let oldestPrimary: Contact | null = null;
    const secondaryContacts: Contact[] = [];

    for (const contact of allRelatedContacts) {
        if (contact.linkPrecedence === 'primary') {
            if (!oldestPrimary) {
                oldestPrimary = contact;
            } else {
                // We found a newer primary, it needs to be demoted to secondary
                await prisma.contact.update({
                    where: { id: contact.id },
                    data: { linkPrecedence: 'secondary', linkedId: oldestPrimary.id }
                });
                secondaryContacts.push({ ...contact, linkPrecedence: 'secondary', linkedId: oldestPrimary.id });
                continue;
            }
        }
        
        if (contact.linkPrecedence === 'secondary' && oldestPrimary) {
             // Ensure existing secondary contacts point to the correct oldest primary if they didn't already
             if(contact.linkedId !== oldestPrimary.id) {
                 await prisma.contact.update({
                    where: { id: contact.id },
                    data: { linkedId: oldestPrimary.id }
                });
                secondaryContacts.push({ ...contact, linkedId: oldestPrimary.id });
             } else {
                 secondaryContacts.push(contact);
             }
        }
    }

    if(!oldestPrimary) {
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
       const newSecondary = await prisma.contact.create({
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
    const emailsSet = new Set<string>();
    const phonesSet = new Set<string>();
    
    if (oldestPrimary.email) emailsSet.add(oldestPrimary.email);
    if (oldestPrimary.phoneNumber) phonesSet.add(oldestPrimary.phoneNumber);

    for (const sc of secondaryContacts) {
         if (sc.email) emailsSet.add(sc.email);
         if (sc.phoneNumber) phonesSet.add(sc.phoneNumber);
    }

    return res.status(200).json({
      contact: {
        primaryContatctId: oldestPrimary.id,
        emails: Array.from(emailsSet),
        phoneNumbers: Array.from(phonesSet),
        secondaryContactIds: secondaryContacts.map(sc => sc.id)
      }
    });

  } catch (error) {
    console.error('Error processing /identify', error);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
