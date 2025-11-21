# Google Ads Enhanced Conversions - Buyer Lead Scoring System

Automated system that calculates dynamic conversion values for PPC buyer leads based on post-conversion activity (inquiries and LOIs) and pushes them to Google Ads via Enhanced Conversions API.

## Overview

**Company:** QuietLight.com (online business brokerage)
**Goal:** Train Google Ads algorithm to optimize for high-value buyer behavior patterns
**Conversion rates:** 5% (6-10 inquiries), 9.5% (11-20), 14-28% (21+)

## Architecture

```
ActiveCampaign → MySQL (inquiries + LOIs) → Calculate Value → Google Ads API
       ↓                                          ↓
   Buyer List                              State Management
```

## Conversion Value Logic

1. **LOI submission**: $2,000 (highest priority, overrides everything)
2. **Inquiry tiers** (if no LOI within 90 days):
   - 1 inquiry: $10
   - 2-5 inquiries: $150
   - 6-10 inquiries: $400 (5% conversion rate)
   - 11-20 inquiries: $800 (9.5% conversion rate)
   - 21+ inquiries: $1,200 (14-28% conversion rate)
3. **Dead lead** (30+ days, no inquiries): $0.01
4. **Base conversion** (still in window, no activity): $50

## Prerequisites

### 1. Google Ads Service Account Access

**You MUST grant your service account access to Google Ads:**

1. Go to: https://ads.google.com
2. Click **Tools & Settings** (wrench icon)
3. Under **Setup**, click **Access and security**
4. Click the **+** button
5. Enter: `google-ads@noted-point-447016-h3.iam.gserviceaccount.com`
6. Set access level: **Standard**
7. Click **Send invitation**

**Without this step, API calls will fail with authorization errors.**

### 2. Find Conversion Action ID

**Option 1: Via Google Ads UI**
1. Go to: https://ads.google.com
2. **Goals** → **Conversions** → **Summary**
3. Find "buy_form" conversion
4. Look at URL: `...conversionActions/[ID]/...`
5. Add to `.env`: `GOOGLE_ADS_CONVERSION_ACTION_ID=[ID]`

**Option 2: Via CLI**
```bash
node src/index.js list-conversions
```

### 3. ActiveCampaign List ID

1. Go to ActiveCampaign Lists
2. Find your PPC buyers list
3. Get the list ID from the URL or API
4. Add to `.env`: `AC_LIST_ID=[ID]`

### 4. GCLID Custom Field (Optional but Recommended)

The system automatically captures gclid values from ActiveCampaign custom fields for **stronger conversion matching**.

**Benefits of including gclid:**
- More accurate attribution (gclid is a direct click identifier)
- Higher match rates in Google Ads
- Better campaign optimization

**Setup:**
1. In ActiveCampaign, create a custom field named "gclid" (if not already created)
2. Ensure it's populated via form submissions with `?gclid=` parameter
3. The system will automatically detect and use it when available

**Note:** The system works perfectly with **email-only matching** for buyers without gclid. Both identifiers are sent when available, falling back to email-only when gclid is missing.

## Installation

```bash
# Install dependencies
npm install

# Copy .env template (already configured with your credentials)
# Just add the missing values:
# - AC_LIST_ID
# - GOOGLE_ADS_CONVERSION_ACTION_ID
```

## Configuration

All configuration is in `.env`:

```bash
# ActiveCampaign (configured)
AC_BASE_URL=https://quietlightbrokerage.api-us1.com
AC_API_KEY=***
AC_LIST_ID=          # <-- ADD THIS

# MySQL via SSH (configured)
SSH_USER=forge
SSH_HOST=206.81.0.240
SSH_KEY=$HOME/.ssh/id_rsa
DB_USER=forge
DB_NAME=ac_prod
DB_PASSWORD=***
DB_LOCAL_PORT=3307

# Google Ads (partially configured)
GOOGLE_ADS_DEVELOPER_TOKEN=YOUR_DEVELOPER_TOKEN_HERE
GOOGLE_ADS_CUSTOMER_ID=YOUR_CUSTOMER_ID
GOOGLE_ADS_CONVERSION_ACTION_ID=    # <-- ADD THIS
GOOGLE_SERVICE_ACCOUNT_PATH=.keys/service-account.json

# Application Settings
DRY_RUN=true         # Set to false for production
TEST_LIMIT=10        # Set to 0 for no limit
LOG_LEVEL=info
TIMEZONE=America/Chicago
```

## Usage

### Test Mode (Recommended First Run)

```bash
# Test with 5 buyers in dry-run mode
DRY_RUN=true TEST_LIMIT=5 npm start

# Test with 10 buyers
DRY_RUN=true TEST_LIMIT=10 npm start

# Test full list without uploading
DRY_RUN=true TEST_LIMIT=0 npm start
```

### Production Mode

```bash
# Run full sync (uploads to Google Ads)
DRY_RUN=false TEST_LIMIT=0 npm start
```

### Utility Commands

```bash
# List Google Ads conversion actions
node src/index.js list-conversions

# Show help
node src/index.js help
```

## State Management

The system tracks which buyers have been uploaded and their current conversion values in `data/state.json`:

```json
{
  "last_run": "2025-10-09T03:00:00Z",
  "buyers": {
    "buyer@example.com": {
      "date_added": "2025-09-15T14:30:00Z",
      "last_sent_value": 150,
      "inquiry_count": 3,
      "has_loi": false,
      "last_upload_date": "2025-10-09T03:00:00Z"
    }
  }
}
```

**Only buyers with changed conversion values are uploaded on subsequent runs.**

## Scheduled Runs (Railway Deployment)

For production deployment on Railway with daily cron:

```javascript
const cron = require('node-cron');

// Run daily at 3am Central
cron.schedule('0 3 * * *', () => {
  runSync();
}, {
  timezone: "America/Chicago"
});
```

## Project Structure

```
OCT-Integrations/
├── src/
│   ├── index.js                  # Main application entry point
│   └── lib/
│       ├── activecampaign.js     # ActiveCampaign API client
│       ├── database.js           # MySQL with SSH tunnel
│       ├── calculator.js         # Conversion value logic
│       ├── state.js              # State file management
│       ├── googleAds.js          # Google Ads API client
│       └── logger.js             # Logging utility
├── data/
│   └── state.json                # State tracking (created on first run)
├── .keys/
│   └── service-account.json      # Google service account
├── .env                          # Configuration
├── package.json
└── README.md
```

## Error Handling

### Critical Errors (Stop Execution)
- Cannot connect to ActiveCampaign
- Cannot connect to MySQL
- Invalid Google Ads credentials
- Missing configuration

### Recoverable Errors (Log & Continue)
- Individual buyer data missing
- MySQL query returns no results for buyer
- Google Ads API partial failure on individual conversion

### Retry Logic
- Google Ads API failures: 3 attempts with exponential backoff
- MySQL connection issues: Handled by tunnel-ssh
- ActiveCampaign rate limits: Built-in axios retry

## Troubleshooting

### "Cannot connect to ActiveCampaign"
- Verify `AC_BASE_URL` and `AC_API_KEY` in `.env`
- Check API key is valid in ActiveCampaign settings

### "Cannot connect to MySQL"
- Verify SSH key exists at `~/.ssh/id_rsa`
- Test SSH connection: `ssh forge@206.81.0.240`
- Check firewall rules

### "Google Ads authorization failed"
- Ensure service account has been granted access (see Prerequisites)
- Verify `GOOGLE_ADS_DEVELOPER_TOKEN` and `GOOGLE_ADS_CUSTOMER_ID`
- Check service account file exists at `.keys/service-account.json`

### "Conversion action ID not found"
- Run `node src/index.js list-conversions`
- Find "buy_form" in the list
- Add ID to `.env`

### No buyers with changed values
- This is normal on subsequent runs if no activity changed
- Check logs for inquiry/LOI counts
- Review `data/state.json` for last uploaded values

## Next Steps

1. ✅ Complete `.env` configuration
   - Add `AC_LIST_ID`
   - Add `GOOGLE_ADS_CONVERSION_ACTION_ID`

2. ✅ Grant service account access in Google Ads UI

3. 🔄 Test with small sample:
   ```bash
   DRY_RUN=true TEST_LIMIT=5 npm start
   ```

4. 🔄 Review output and verify calculations

5. 🔄 Run first production sync:
   ```bash
   DRY_RUN=false TEST_LIMIT=10 npm start
   ```

6. 🔄 Monitor results in Google Ads

7. 🔄 Deploy to Railway with cron schedule

## Support

For issues or questions:
- Review logs with `LOG_LEVEL=debug`
- Check `data/state.json` for current state
- Verify all prerequisites are complete

## License

MIT
