const mysql = require('mysql2/promise');
const { createTunnel } = require('tunnel-ssh');
const { utils } = require('ssh2');
const fs = require('fs');
const os = require('os');
const path = require('path');
const logger = require('./logger');

class Database {
  constructor() {
    this.connection = null;
    this.tunnel = null;
    this.tempKeyPath = null;
  }

  /**
   * Get SSH private key (from file or environment variable)
   */
  getSSHPrivateKey() {
    // Check if SSH_KEY_CONTENT is set (for Railway/cloud deployment)
    if (process.env.SSH_KEY_CONTENT) {
      logger.info('Using SSH key from environment variable');

      // Decode if base64 encoded or handle missing headers
      let keyContent = process.env.SSH_KEY_CONTENT;
      const originalStart = keyContent.substring(0, 50);
      logger.info(`SSH key format detection: starts with "${originalStart}"`);

      // Check if it's the base64 content without headers (Railway might strip them)
      const hasNewline = keyContent.includes('\n');
      const hasHeaders = keyContent.startsWith('-----');
      const isBase64Chars = /^[A-Za-z0-9+/=]+$/.test(keyContent);
      // Check if base64 WITH newlines (strip newlines and test)
      const isBase64WithNewlines = /^[A-Za-z0-9+/=\n\r]+$/.test(keyContent);

      logger.info(`Key analysis: hasNewline=${hasNewline}, hasHeaders=${hasHeaders}, isBase64Chars=${isBase64Chars}, isBase64WithNewlines=${isBase64WithNewlines}`);

      // Case 1: Base64 content with newlines but no headers (most common Railway scenario)
      if (hasNewline && !hasHeaders && isBase64WithNewlines) {
        logger.info('Detected base64 content with newlines but no headers, reconstructing OpenSSH key...');
        // Add OpenSSH headers
        keyContent = '-----BEGIN OPENSSH PRIVATE KEY-----\n' +
                     keyContent.trim() + '\n' +
                     '-----END OPENSSH PRIVATE KEY-----\n';
      }
      // Case 2: Base64 content without newlines or headers (compact base64)
      else if (!hasNewline && !hasHeaders && isBase64Chars) {
        logger.info('Detected compact base64 content without headers, reconstructing OpenSSH key...');
        // Add OpenSSH headers and split into lines
        const lines = keyContent.match(/.{1,64}/g) || [];
        keyContent = '-----BEGIN OPENSSH PRIVATE KEY-----\n' +
                     lines.join('\n') + '\n' +
                     '-----END OPENSSH PRIVATE KEY-----\n';
      }
      // Case 3: Escaped newlines (literal \n characters)
      else if (keyContent.includes('\\n')) {
        logger.info('Detected escaped newlines, replacing...');
        keyContent = keyContent.replace(/\\n/g, '\n');
      }

      logger.info(`After processing, key starts with: "${keyContent.substring(0, 50)}"`);

      // Try to parse and convert the key format
      let finalKeyContent = keyContent;
      try {
        const parsed = utils.parseKey(keyContent);
        if (parsed instanceof Error) {
          logger.warn(`parseKey returned error: ${parsed.message}, will try using key as-is`);
        } else if (parsed && typeof parsed.getPrivatePEM === 'function') {
          try {
            finalKeyContent = parsed.getPrivatePEM();
            logger.info('Successfully converted OpenSSH key to PEM format');
          } catch (err) {
            logger.info('Could not convert to PEM, using original format');
          }
        } else {
          logger.info('Key parsed successfully, using as-is');
        }
      } catch (err) {
        logger.warn(`Failed to parse SSH key: ${err.message}, will try using key as-is`);
      }

      // Write to temporary file
      this.tempKeyPath = path.join(os.tmpdir(), 'ssh_key_temp');
      fs.writeFileSync(this.tempKeyPath, finalKeyContent, { mode: 0o600 });
      return fs.readFileSync(this.tempKeyPath);
    }

    // Fall back to SSH_KEY file path (for local development)
    if (process.env.SSH_KEY) {
      logger.debug('Using SSH key from file path');
      const keyPath = process.env.SSH_KEY.replace('$HOME', process.env.HOME);
      return fs.readFileSync(keyPath);
    }

    throw new Error('SSH key not configured. Set either SSH_KEY_CONTENT (for Railway) or SSH_KEY (for local)');
  }

  /**
   * Establish SSH tunnel and MySQL connection
   */
  async connect() {
    try {
      logger.info('Establishing SSH tunnel to MySQL server');

      // SSH tunnel configuration
      const sshOptions = {
        host: process.env.SSH_HOST,
        port: parseInt(process.env.SSH_PORT) || 22,
        username: process.env.SSH_USER,
        privateKey: this.getSSHPrivateKey(),
      };

      const tunnelOptions = {
        autoClose: false,
      };

      const serverOptions = {
        port: parseInt(process.env.DB_LOCAL_PORT) || 3307,
      };

      const forwardOptions = {
        dstAddr: process.env.REMOTE_DB_HOST,
        dstPort: parseInt(process.env.REMOTE_DB_PORT) || 3306,
      };

      // Create SSH tunnel
      const [server, conn] = await createTunnel(
        tunnelOptions,
        serverOptions,
        sshOptions,
        forwardOptions
      );

      this.tunnel = { server, conn };
      logger.info('SSH tunnel established');

      // Connect to MySQL through tunnel
      this.connection = await mysql.createConnection({
        host: '127.0.0.1',
        port: parseInt(process.env.DB_LOCAL_PORT) || 3307,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
      });

      logger.info('MySQL connection established');

    } catch (error) {
      logger.error('Failed to connect to database', { error: error.message });
      throw error;
    }
  }

  /**
   * Get inquiry data for a list of buyer emails within 90 days of their join date
   * @param {Array} buyers - Array of buyer objects with email and date_added
   * @returns {Object} Map of email -> inquiry data
   */
  async getInquiryData(buyers) {
    try {
      logger.info(`Fetching inquiry data (90-day window per buyer) for ${buyers.length} buyers`);

      if (buyers.length === 0) {
        return {};
      }

      // Compute counts strictly within [date_added, date_added + 90 days] per buyer
      const inquiryData = {};
      const query = `
        SELECT
          ce.email,
          COUNT(i.id) as inquiry_count,
          MIN(i.created_at) as first_inquiry_date,
          MAX(i.created_at) as most_recent_inquiry_date
        FROM inquiries i
        INNER JOIN contacts c ON i.contact_id = c.id
        INNER JOIN contact_emails ce ON c.id = ce.contact_id
        WHERE ce.email = ?
          AND ce.is_primary = 1
          AND i.created_at BETWEEN ? AND ?
        GROUP BY ce.email
      `;

      let idx = 0;
      for (const buyer of buyers) {
        const start = new Date(buyer.date_added);
        const end = new Date(start);
        end.setDate(end.getDate() + 90);

        const params = [buyer.email, start.toISOString().slice(0, 19).replace('T', ' '), end.toISOString().slice(0, 19).replace('T', ' ')];
        const [rows] = await this.connection.execute(query, params);
        if (rows.length > 0) {
          const row = rows[0];
          inquiryData[buyer.email] = {
            inquiry_count: row.inquiry_count,
            first_inquiry_date: row.first_inquiry_date,
            most_recent_inquiry_date: row.most_recent_inquiry_date,
          };
        } else {
          inquiryData[buyer.email] = {
            inquiry_count: 0,
            first_inquiry_date: null,
            most_recent_inquiry_date: null,
          };
        }

        idx += 1;
        if (idx % 100 === 0) {
          logger.debug(`Processed inquiry windows for ${idx} buyers`);
        }
      }

      logger.info(`Found inquiry data for ${Object.keys(inquiryData).length} buyers (windowed)`);
      return inquiryData;

    } catch (error) {
      logger.error('Failed to fetch inquiry data', { error: error.message });
      throw error;
    }
  }

  /**
   * Get LOI data for a list of buyer emails
   * @param {Array} buyers - Array of buyer objects with email and date_added
   * @returns {Object} Map of email -> LOI data
   */
  async getLoiData(buyers) {
    try {
      logger.info(`Fetching LOI data for ${buyers.length} buyers`);

      if (buyers.length === 0) {
        return {};
      }

      const loiData = {};
      const batchSize = 100;

      for (let i = 0; i < buyers.length; i += batchSize) {
        const batch = buyers.slice(i, i + batchSize);
        const emails = batch.map(b => b.email);

        // Create placeholders for IN clause
        const placeholders = emails.map(() => '?').join(',');

        const query = `
          SELECT
            ce.email,
            MIN(l.signed_date) as first_loi_date,
            MAX(l.signed_date) as most_recent_loi_date,
            COUNT(l.id) as loi_count,
            SUM(l.cash_at_close) as total_loi_value
          FROM lois l
          INNER JOIN contacts c ON l.buyer_id = c.id
          INNER JOIN contact_emails ce ON c.id = ce.contact_id
          WHERE ce.email IN (${placeholders})
            AND ce.is_primary = 1
          GROUP BY ce.email
        `;

        const [rows] = await this.connection.execute(query, emails);

        for (const row of rows) {
          loiData[row.email] = {
            has_loi: true,
            first_loi_date: row.first_loi_date,
            most_recent_loi_date: row.most_recent_loi_date,
            loi_count: row.loi_count,
            total_loi_value: row.total_loi_value,
          };
        }

        logger.debug(`Processed LOI batch ${i / batchSize + 1}`);
      }

      logger.info(`Found LOI data for ${Object.keys(loiData).length} buyers`);
      return loiData;

    } catch (error) {
      logger.error('Failed to fetch LOI data', { error: error.message });
      throw error;
    }
  }

  /**
   * Enrich buyers with inquiry and LOI data
   * @param {Array} buyers - Array of buyer objects
   * @returns {Array} Enriched buyer objects
   */
  async enrichBuyers(buyers) {
    try {
      logger.info(`Enriching ${buyers.length} buyers with database data`);

      const [inquiryData, loiData] = await Promise.all([
        this.getInquiryData(buyers),
        this.getLoiData(buyers),
      ]);

      const enrichedBuyers = buyers.map(buyer => {
        const inquiries = inquiryData[buyer.email] || {
          inquiry_count: 0,
          first_inquiry_date: null,
          most_recent_inquiry_date: null,
        };

        const loi = loiData[buyer.email] || {
          has_loi: false,
          first_loi_date: null,
          most_recent_loi_date: null,
          loi_count: 0,
          total_loi_value: 0,
        };

        // Filter inquiries within 90 days of buyer's date_added
        const dateAdded = new Date(buyer.date_added);
        const ninetyDaysLater = new Date(dateAdded);
        ninetyDaysLater.setDate(ninetyDaysLater.getDate() + 90);

        let inquiriesWithin90Days = 0;
        if (inquiries.inquiry_count > 0) {
          // Check if inquiries fall within the 90-day window
          const firstInquiry = new Date(inquiries.first_inquiry_date);
          const lastInquiry = new Date(inquiries.most_recent_inquiry_date);

          if (firstInquiry >= dateAdded && firstInquiry <= ninetyDaysLater) {
            inquiriesWithin90Days = inquiries.inquiry_count;
          }
        }

        // Check if LOI is within 90 days
        let loiWithin90Days = false;
        let loiDate = null;
        if (loi.has_loi) {
          const firstLoi = new Date(loi.first_loi_date);
          if (firstLoi >= dateAdded && firstLoi <= ninetyDaysLater) {
            loiWithin90Days = true;
            loiDate = loi.first_loi_date;
          }
        }

        return {
          ...buyer,
          inquiry_count: inquiriesWithin90Days,
          first_inquiry_date: inquiries.first_inquiry_date,
          most_recent_inquiry_date: inquiries.most_recent_inquiry_date,
          has_loi: loiWithin90Days,
          loi_date: loiDate,
          loi_count: loi.loi_count,
          total_loi_value: loi.total_loi_value,
        };
      });

      logger.info(`Enrichment complete. ${enrichedBuyers.filter(b => b.inquiry_count > 0).length} buyers with inquiries, ${enrichedBuyers.filter(b => b.has_loi).length} buyers with LOIs`);

      return enrichedBuyers;

    } catch (error) {
      logger.error('Failed to enrich buyers', { error: error.message });
      throw error;
    }
  }

  /**
   * Close database connection and SSH tunnel
   */
  async disconnect() {
    try {
      if (this.connection) {
        await this.connection.end();
        logger.info('MySQL connection closed');
      }

      if (this.tunnel) {
        this.tunnel.server.close();
        this.tunnel.conn.end();
        logger.info('SSH tunnel closed');
      }

      // Clean up temporary SSH key file if it exists
      if (this.tempKeyPath && fs.existsSync(this.tempKeyPath)) {
        fs.unlinkSync(this.tempKeyPath);
        logger.debug('Temporary SSH key file removed');
      }
    } catch (error) {
      logger.error('Error during disconnect', { error: error.message });
    }
  }
}

module.exports = Database;
