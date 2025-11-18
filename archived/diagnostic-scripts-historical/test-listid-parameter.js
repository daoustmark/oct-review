require('dotenv').config();
const axios = require('axios');

const client = axios.create({
  baseURL: process.env.AC_BASE_URL,
  headers: {
    'Api-Token': process.env.AC_API_KEY,
    'Content-Type': 'application/json',
  },
});

async function testListIdParameter() {
  console.log('\n=== Testing /api/3/contacts with listid parameter ===\n');

  // Test with listid parameter
  const response = await client.get('/api/3/contacts', {
    params: {
      listid: 45,
      status: 1, // Active only
      limit: 10,
    },
  });

  const contacts = response.data.contacts || [];
  console.log(`✅ Returned ${contacts.length} contacts\n`);

  // Show first few contacts
  for (const contact of contacts.slice(0, 3)) {
    console.log(`Contact: ${contact.email}`);
    console.log(`  ID: ${contact.id}`);
    console.log(`  Created: ${contact.cdate}`);
    console.log('---');
  }

  // Check meta to confirm listid was applied
  console.log('\nMeta page_input:', response.data.meta?.page_input);

  // Count total with listid
  console.log('\n=== Counting total contacts on list 45 ===\n');

  const countResponse = await client.get('/api/3/contacts', {
    params: {
      listid: 45,
      status: 1,
      limit: 1, // Just need the count
    },
  });

  const total = countResponse.data.meta?.total || 0;
  console.log(`Total contacts on list 45: ${total}`);
  console.log(`Expected from UI: 4,731`);

  if (Math.abs(total - 4731) < 100) {
    console.log(`✅ Count matches! The listid parameter works correctly.`);
  } else {
    console.log(`⚠️  Count mismatch: ${total} vs 4,731 expected`);
  }
}

testListIdParameter().catch(err => {
  console.error('Error:', err.message);
  console.error(err.response?.data);
});
