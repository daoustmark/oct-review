const axios = require('axios');
const logger = require('./logger');

class ActiveCampaignClient {
  constructor() {
    this.baseUrl = process.env.AC_BASE_URL;
    this.apiKey = process.env.AC_API_KEY;
    this.listId = process.env.AC_LIST_ID;

    if (!this.baseUrl || !this.apiKey) {
      throw new Error('ActiveCampaign credentials not configured in .env');
    }

    this.client = axios.create({
      baseURL: this.baseUrl,
      headers: {
        'Api-Token': this.apiKey,
        'Content-Type': 'application/json',
      },
    });
  }

  /**
   * Get custom field values for a contact
   * @param {string} contactId
   * @returns {Object} Map of field name -> value
   */
  async getContactFieldValues(contactId) {
    try {
      const response = await this.client.get(`/api/3/contacts/${contactId}/fieldValues`);
      const fieldValues = {};

      for (const fv of response.data.fieldValues || []) {
        // Get the field details to find the field name
        const fieldResponse = await this.client.get(`/api/3/fields/${fv.field}`);
        const fieldName = fieldResponse.data.field?.title || fv.field;
        fieldValues[fieldName] = fv.value;
      }

      return fieldValues;
    } catch (error) {
      logger.debug(`Failed to fetch field values for contact ${contactId}`, {
        error: error.message
      });
      return {};
    }
  }

  /**
   * Fetch all contacts from a specific list
   * @param {number} limit - Limit for testing (0 = no limit)
   * @returns {Array} Array of contact objects with email, date_added, and gclid
   */
  async fetchBuyerContacts(limit = 0) {
    try {
      logger.info('Fetching buyer contacts from ActiveCampaign', {
        listId: this.listId,
        limit: limit || 'no limit'
      });

      if (!this.listId) {
        throw new Error('AC_LIST_ID not configured in .env. Please set the PPC buyer list ID.');
      }

      // PHASE 1: Collect contact IDs from the list
      // The filters[lists] parameter does NOT work in AC API v3, so we use contactLists endpoint
      logger.info('Phase 1: Collecting contact IDs from list...', {
        test_limit: limit || 'no limit'
      });

      const validContactIds = new Set();
      let offset = 0;
      const batchSize = 100;
      let batchCount = 0;

      // If TEST_LIMIT is set, only collect enough IDs to satisfy the limit
      // No point collecting 16,000 IDs if we only need 30
      const maxIdsToCollect = limit > 0 ? limit * 10 : Infinity; // Collect 10x limit as buffer

      while (true) {
        logger.info(`Phase 1 progress: Fetching batch at offset ${offset}...`);

        const listResponse = await this.client.get('/api/3/contactLists', {
          params: {
            'filters[list]': this.listId,
            'filters[status]': 1, // Only active subscribers
            limit: batchSize,
            offset: offset,
          },
        });

        const contactListRecords = listResponse.data.contactLists || [];
        batchCount++;

        logger.info(`Phase 1 progress: Batch ${batchCount} returned ${contactListRecords.length} contactList records (total IDs: ${validContactIds.size})`);

        if (contactListRecords.length === 0) {
          logger.info('Phase 1 progress: No more records found, completing Phase 1');
          break;
        }

        // Add contact IDs to our Set
        for (const record of contactListRecords) {
          validContactIds.add(record.contact);

          // Stop early if we've collected enough for TEST_LIMIT
          if (limit > 0 && validContactIds.size >= maxIdsToCollect) {
            logger.info(`Phase 1 progress: Collected enough IDs for TEST_LIMIT (${validContactIds.size} >= ${maxIdsToCollect})`);
            break;
          }
        }

        // Check if we've collected enough
        if (limit > 0 && validContactIds.size >= maxIdsToCollect) {
          break;
        }

        offset += batchSize;

        if (contactListRecords.length < batchSize) {
          logger.info(`Phase 1 progress: Final batch complete (${contactListRecords.length} < ${batchSize})`);
          break;
        }
      }

      logger.info(`Phase 1 complete: Found ${validContactIds.size} contacts on list ${this.listId}`);

      // PHASE 2: Batch fetch contacts and filter to valid IDs
      // We fetch in batches and check against our Set of valid IDs
      // Stop early once we've found all contacts from our list
      logger.info('Phase 2: Batch fetching contacts and filtering...');

      const buyers = [];
      const remainingIds = new Set(validContactIds);
      offset = 0;
      let totalProcessed = 0;

      while (remainingIds.size > 0 && (limit === 0 || buyers.length < limit)) {
        // Fetch batch of contacts with fieldValues
        const contactsResponse = await this.client.get('/api/3/contacts', {
          params: {
            limit: batchSize,
            offset: offset,
            include: 'fieldValues',
          },
        });

        const contacts = contactsResponse.data.contacts || [];

        if (contacts.length === 0) {
          logger.warn(`Pagination ended but still missing ${remainingIds.size} contacts from list`);
          break;
        }

        // Filter to only contacts that are on our list
        for (const contact of contacts) {
          if (!remainingIds.has(contact.id)) {
            continue; // Skip contacts not on list 45
          }

          // Remove from remaining IDs
          remainingIds.delete(contact.id);

          // Extract gclid from fieldValues if it exists
          let gclid = null;

          if (contact.fieldValues && Array.isArray(contact.fieldValues)) {
            const gclidField = contact.fieldValues.find(fv =>
              fv.field && (
                fv.field.toLowerCase().includes('gclid') ||
                fv.value?.match(/^Gclid[A-Za-z0-9_-]+$/)
              )
            );

            if (gclidField && gclidField.value) {
              gclid = gclidField.value;
            }
          }

          buyers.push({
            email: contact.email,
            date_added: contact.cdate,
            ac_contact_id: contact.id,
            gclid: gclid,
          });

          totalProcessed++;

          // Progress logging every 500 contacts found
          if (totalProcessed % 500 === 0) {
            logger.info(`Fetching progress: ${totalProcessed}/${validContactIds.size} contacts retrieved (${remainingIds.size} remaining)...`);
          }

          // Stop if we've reached the test limit
          if (limit > 0 && buyers.length >= limit) {
            logger.info(`Reached test limit of ${limit} buyers`, {
              with_gclid: buyers.filter(b => b.gclid).length,
            });
            return buyers;
          }
        }

        offset += batchSize;

        // Safety check - if we get less than batch size, we're at the end
        if (contacts.length < batchSize) {
          if (remainingIds.size > 0) {
            logger.warn(`Reached end of contacts but still missing ${remainingIds.size} from list`);
          }
          break;
        }
      }

      const gclidCount = buyers.filter(b => b.gclid).length;
      logger.info(`Fetched ${buyers.length} total buyer contacts from list ${this.listId}`, {
        with_gclid: gclidCount,
        without_gclid: buyers.length - gclidCount,
        sample_emails: buyers.slice(0, 3).map(b => b.email),
      });

      return buyers;

    } catch (error) {
      logger.error('Failed to fetch ActiveCampaign contacts', {
        error: error.message,
        response: error.response?.data,
      });
      throw error;
    }
  }

  /**
   * Get a specific contact by email
   * @param {string} email
   * @returns {Object|null}
   */
  async getContactByEmail(email) {
    try {
      const response = await this.client.get('/api/3/contacts', {
        params: {
          email: email,
        },
      });

      const contacts = response.data.contacts || [];
      return contacts.length > 0 ? contacts[0] : null;

    } catch (error) {
      logger.error('Failed to fetch contact by email', {
        email,
        error: error.message
      });
      return null;
    }
  }
}

module.exports = ActiveCampaignClient;
