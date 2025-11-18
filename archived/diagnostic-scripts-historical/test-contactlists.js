require('dotenv').config();
const axios = require('axios');

const client = axios.create({
  baseURL: process.env.AC_BASE_URL,
  headers: {
    'Api-Token': process.env.AC_API_KEY,
    'Content-Type': 'application/json',
  },
});

async function testContactListsFilter() {
  console.log('\n=== Testing /api/3/contactLists filter ===\n');

  // Fetch first batch with filter
  const response = await client.get('/api/3/contactLists', {
    params: {
      'filters[list]': '45',
      'filters[status]': 1,
      limit: 10,
      offset: 0,
    },
  });

  const records = response.data.contactLists || [];
  console.log(`Returned ${records.length} contactList records\n`);

  // Check each record
  for (const record of records.slice(0, 5)) {
    console.log('ContactList Record:', {
      id: record.id,
      contact_id: record.contact,
      list_id: record.list,
      status: record.status,
    });

    // Verify this is actually for list 45
    if (record.list !== '45') {
      console.log(`❌ ERROR: Record ${record.id} is for list ${record.list}, NOT list 45!`);
    } else {
      console.log(`✅ Correct: Record is for list 45`);
    }
    console.log('---');
  }

  // Count total records for list 45
  console.log('\nCounting total contactList records...');
  let total = 0;
  let offset = 0;
  const uniqueContactIds = new Set();

  while (true) {
    const batchResponse = await client.get('/api/3/contactLists', {
      params: {
        'filters[list]': '45',
        'filters[status]': 1,
        limit: 100,
        offset: offset,
      },
    });

    const batchRecords = batchResponse.data.contactLists || [];
    if (batchRecords.length === 0) break;

    total += batchRecords.length;

    // Track unique contact IDs
    for (const record of batchRecords) {
      uniqueContactIds.add(record.contact);
    }

    console.log(`Batch at offset ${offset}: ${batchRecords.length} records (total: ${total}, unique contacts: ${uniqueContactIds.size})`);

    offset += 100;
    if (batchRecords.length < 100) break;

    // Safety limit
    if (offset > 5000) {
      console.log('Safety limit reached, stopping...');
      break;
    }
  }

  console.log(`\nFinal count:`);
  console.log(`- Total contactList records: ${total}`);
  console.log(`- Unique contact IDs: ${uniqueContactIds.size}`);
  console.log(`- Expected from UI: 4,731`);

  if (uniqueContactIds.size > 5000) {
    console.log(`\n❌ ERROR: Found ${uniqueContactIds.size} contacts, but UI shows 4,731!`);
    console.log('This suggests the filter is NOT working correctly.');
  } else {
    console.log(`\n✅ Count matches expected range`);
  }
}

testContactListsFilter().catch(err => {
  console.error('Error:', err.message);
  console.error(err.response?.data);
});
