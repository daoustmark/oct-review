# OCT Implementation Summary
**Quiet Light Brokerage - Offline Conversion Tracking System**

## System Overview

We implement a three-part system to track Google Ads conversions and update their values based on post-conversion buyer behavior. The system runs daily on Railway, processing buyers from the last 90 days and sending conversion value updates to Google Ads.

---

## Part 1: Google Tag Manager (Browser-Side Conversion Capture)

### Transaction ID Generation Tag
**Tag Name:** "HTML – QL Set Transaction ID"
**Trigger:** All Pages
**Purpose:** Generate unique identifier for each visitor session

**Implementation:**
- Generates UUID v4 on page load
- Stores transaction ID in multiple locations:
  - Cookie: `ql_txn_id` (90-day expiry)
  - localStorage: `ql_txn_id`
  - dataLayer: `transactionId`
  - Hidden form field: `ads_txn_id` (auto-populated via JavaScript)

### Conversion Tracking Tag
**Tag Name:** "Google Ads Conversion Tracking"
**Trigger:** Valuation form success page (`/valuation-form-success`)
**Purpose:** Send initial conversion to Google Ads with transaction ID

**Implementation:**
- Google Ads conversion tag (gtag.js)
- Parameters sent:
  - `send_to`: Google Ads conversion action ID
  - `value`: 50 (base conversion value)
  - `currency`: "USD"
  - `transaction_id`: Retrieved from `{{Cookie – ql_txn_id}}`

**Tag Sequencing:**
- Transaction ID setup tag fires BEFORE conversion tag
- Ensures transaction ID is available when conversion fires

---

## Part 2: ActiveCampaign CRM (Data Storage)

### Contact Storage
**List ID:** 45 (PPC Buyers)
**Custom Fields:**
- Field 73: `ads_txn_id` (stores transaction ID from GTM form field)
- GCLID field: Stores Google Click ID (when available)

### Form Integration
**Valuation Form → ActiveCampaign:**
- Contact email, name, phone
- Transaction ID (from hidden `ads_txn_id` field)
- Contact added to List 45 automatically
- Timestamp recorded as `created_date`

### API Access
**Endpoint:** `https://quietlightbrokerage.api-us1.com/api/3/contacts`
**Method:** Fetch contacts from List 45 with 90-day filter
**Authentication:** API key in header

---

## Part 3: MySQL Database (Behavioral Data)

We connect to our CRM database via SSH tunnel and enrich the ActiveCampaign contact data with two key behavioral signals:

1. **Inquiry volume** - How many listings the buyer has inquired about (last 90 days)
2. **LOI status** - Whether the buyer has submitted a Letter of Intent (purchase offer)

These enrichment signals are used to calculate the dynamic conversion value in the 8-tier system.

---

## Part 4: OCT Node.js Application (Value Calculation & Upload)

### Application Architecture
**Platform:** Railway (daily cron at 3am Central)
**Language:** Node.js
**Entry Point:** `src/index.js`

### Core Modules

**src/lib/activecampaign.js**
- Fetches buyers from List 45 with 90-day filter
- Retrieves transaction IDs from field 73
- Batch processing (100 contacts per API call)

**src/lib/database.js**
- Connects to MySQL via SSH tunnel
- Enriches buyers with inquiry counts and LOI status
- Batch queries (100 emails at a time)

**src/lib/calculator.js**
- Implements 8-tier conversion value system
- Assigns value based on inquiry count and LOI status
- Returns value between $0.01 (dead lead) and $2,000 (LOI submitted)

**src/lib/state.js**
- Manages `data/state.json` file
- Tracks which buyers have been uploaded
- Stores last uploaded value per buyer
- Detects value changes (only upload when changed)

**src/lib/googleAds.js**
- Google Ads API client (v21.0.1)
- OAuth2 authentication
- Two upload methods:
  1. `uploadConversion()` - New conversions
  2. `uploadConversionAdjustment()` - Value changes (restatements)

### Conversion Value Logic (8 Tiers)

| Buyer Behavior | Value | Tier |
|----------------|-------|------|
| LOI submitted | $2,000 | 1 (highest) |
| 21+ inquiries | $1,200 | 2 |
| 11-20 inquiries | $800 | 3 |
| 6-10 inquiries | $400 | 4 |
| 2-5 inquiries | $150 | 5 |
| 1 inquiry | $10 | 6 |
| Base (< 30 days, no inquiries) | $50 | 7 |
| Dead lead (30+ days, no activity) | $0.01 | 8 (lowest) |

**Implementation:** `src/lib/calculator.js:calculateConversionValues()`

### Daily Processing Flow

```
1. Fetch buyers from ActiveCampaign (List 45, last 90 days)
   ↓
2. For each buyer, query MySQL for:
   - Inquiry count (last 90 days)
   - LOI submissions
   ↓
3. Calculate conversion value (8-tier system)
   ↓
4. Compare with state file:
   - New buyer? → Upload new conversion
   - Value changed? → Upload adjustment
   - No change? → Skip
   ↓
5. Upload to Google Ads Enhanced Conversions API
   ↓
6. Update state file with new values
```

---

## Google Ads Enhanced Conversions API

### Upload Method 1: New Conversions
**API Endpoint:** `googleAdsService.uploadClickConversions()`

**Payload:**
```javascript
{
  conversion_action: "customers/{id}/conversionActions/{action_id}",
  conversion_date_time: "2025-10-14T15:30:00-05:00",
  conversion_value: 150.0,
  currency_code: "USD",
  user_identifiers: [
    { hashed_email: "sha256_hash" },  // Always sent
    { gclid: "Cj0K..." }               // When available
  ]
}
```

### Upload Method 2: Conversion Adjustments (Value Changes)
**API Endpoint:** `googleAdsService.uploadConversionAdjustments()`

**Payload:**
```javascript
{
  conversion_action: "customers/{id}/conversionActions/{action_id}",
  adjustment_type: "RESTATEMENT",
  order_id: "62e580a9-6775-4b3d-b9e3-54f54e197bf5",  // Transaction ID
  conversion_date_time: "2025-10-14T15:30:00-05:00",
  restatement_value: {
    adjusted_value: 400.0,  // New value
    currency_code: "USD"
  },
  user_identifiers: [
    { hashed_email: "sha256_hash" }
  ]
}
```

**Key Difference:**
- New conversions: Create initial conversion record
- Adjustments: Update existing conversion value (requires `order_id` = transaction ID)

### Authentication
- OAuth2 with refresh token (stored in `.keys/ga-token.txt`)
- Developer token in environment variables
- Customer ID: Quiet Light Google Ads account

### Batch Processing
- 50 conversions per API call (Google recommendation)
- Retry logic with exponential backoff (3 attempts)
- Partial failure handling (some succeed, some fail in batch)

---

## State Management

### File: `data/state.json`

**Purpose:**
- Prevents duplicate uploads
- Tracks last uploaded value per buyer
- Detects value changes for adjustment uploads

**Structure:**
```json
{
  "last_run": "2025-10-14T03:00:00Z",
  "buyers": {
    "buyer@example.com": {
      "date_added": "2025-09-15T14:30:00Z",
      "last_sent_value": 150,
      "inquiry_count": 3,
      "has_loi": false,
      "last_upload_date": "2025-10-14T03:00:00Z",
      "transaction_id": "62e580a9-6775-4b3d-b9e3-54f54e197bf5",
      "gclid": "Cj0K..."  // When available
    }
  }
}
```

**Logic:**
- **New buyer** (not in state): Upload new conversion
- **Value changed** (different from `last_sent_value`): Upload adjustment
- **No change**: Skip (no API call)

---

## Transaction ID System (End-to-End)

### Why Transaction IDs?

**Problem with email-only matching:**
- Match rate: 40-60%
- Requires user signed into Google
- Fails across devices
- Privacy tools interfere

**Solution with transaction IDs:**
- Match rate: 80-90%
- Deterministic lookup (not probabilistic)
- Device-independent
- Works without Google account

### Transaction ID Flow

```
GTM (Browser)              ActiveCampaign           Google Ads
─────────────              ──────────────           ──────────
Generate UUID        →     Store in field 73    ←   Initial conversion
"62e580a9..."              (ads_txn_id)             (transaction_id)
     ↓                           ↓                        ↓
Send with conversion        Permanent storage       Linked to conversion
     ↓                           ↓                        ↓
                           OCT reads value         OCT sends adjustment
                           + transaction ID        (order_id = txn ID)
                                 ↓                        ↓
                           ╔════════════════════════════════╗
                           ║  Google matches by order_id   ║
                           ║  (finds original conversion)   ║
                           ║  Updates value: $50 → $150     ║
                           ╚════════════════════════════════╝
```

### Current Transaction ID Coverage
- **Overall:** 65% of buyers have transaction IDs
- **Recent (last 7 days):** 68% coverage
- **Improving over time** since October 19, 2025 implementation

---

## Deployment

### Railway Platform
- **Schedule:** Daily cron at 3am Central
- **Build:** Automatic from git push to main branch
- **Environment:** All variables configured in Railway dashboard
- **Logs:** Accessible via Railway CLI or web dashboard

### Local Testing
```bash
# Dry run (no API uploads)
DRY_RUN=true node src/index.js

# Test with limited buyers
TEST_LIMIT=5 node src/index.js

# Debug mode
LOG_LEVEL=debug DRY_RUN=true node src/index.js
```

---

## Key Metrics

### Transaction ID Coverage
- **Current:** 65% overall, 68% last 7 days
- **Target:** 80%+ for optimal match rates
- **Improving:** Deployed October 19, 2025

### Expected Match Rates
- **With transaction ID:** 80-90% (deterministic)
- **Without transaction ID (email only):** 40-60% (probabilistic)

### Conversion Value Distribution
- **$2,000 (LOI):** ~2-3% of buyers
- **$800-$1,200 (high engagement):** ~5-10%
- **$150-$400 (moderate engagement):** ~30-40%
- **$10-$50 (low/no engagement):** ~50-60%
- **$0.01 (dead leads):** ~5-10%

---

## Recent Fixes

### GTM Transaction ID Fix (November 18, 2025)
**Problem:** Transaction IDs generated but NOT sent to Google Ads
**Impact:** 100% adjustment upload failure rate
**Fix:** Added `transactionId` parameter to Google Ads conversion tag

**Before:**
```javascript
gtag('event', 'conversion', {
  'send_to': 'AW-XXXXX/buy_form',
  'value': 50,
  'currency': 'USD'
  // Missing: transaction_id
});
```

**After:**
```javascript
gtag('event', 'conversion', {
  'send_to': 'AW-XXXXX/buy_form',
  'value': 50,
  'currency': 'USD',
  'transaction_id': '{{Cookie – ql_txn_id}}'  // ADDED
});
```

**Status:** Fixed in GTM container (`gtm/GTM-W2ZP73_workspace1000081_FIXED.json`), pending deployment

---

## Technical Implementation Notes

### Email Hashing
- SHA256 algorithm
- Normalization: lowercase, trim whitespace
- Implementation: `src/lib/googleAds.js:hashEmail()`

### Attribution Window
- **90 days** enforced at multiple levels:
  - ActiveCampaign API filter: `filters[created_after]`
  - Database queries: `WHERE created_at >= DATE_SUB(NOW(), INTERVAL 90 DAY)`
  - Value calculation: Only count inquiries/LOIs within 90 days

### Duplicate Prevention
- State file tracks all uploaded buyers
- Compare email hash before each upload
- Skip if no value change detected

### Error Handling
- Retry logic (3 attempts with exponential backoff)
- Partial failure handling (log failed conversions, continue with batch)
- Detailed logging for troubleshooting

---

## Support Tools

### Diagnostic Scripts (Repository Root)

**calculate-match-rate.js**
- Calculates match rate (uploaded vs. reported by Google Ads)
- Interpretation guide (80%+ excellent, 40-79% moderate, <40% poor)

**simple-match-check.js**
- Analyzes transaction ID coverage in state file
- Shows percentage of buyers with transaction IDs

**check-active-conversions.js**
- Lists all conversion actions in Google Ads account
- Identifies which can receive API uploads

### CLI Commands
```bash
# Main sync
node src/index.js

# List conversion actions
node src/index.js list-conversions

# Help
node src/index.js help
```

---

## System Dependencies

**Node.js Packages:**
- `google-ads-api` v21.0.1 - Google Ads API client
- `axios` - ActiveCampaign HTTP requests
- `mysql2` - Database connection
- `ssh2` - SSH tunnel for database
- `dotenv` - Environment variable management
- `winston` - Logging

**External Services:**
- ActiveCampaign (CRM)
- MySQL database (via SSH tunnel)
- Google Ads API
- Railway (deployment platform)

---

## Architecture Decisions

### Why Daily Cron (Not Real-Time)?
- Buyer behavior changes slowly (inquiries submitted over weeks/months)
- API rate limits (batching more efficient)
- Allows for data validation and error recovery
- Reduces API costs

### Why State File (Not Database)?
- Simple, lightweight (JSON file)
- Easy to backup/restore
- No additional infrastructure
- Sufficient for volume (~100-200 buyers/day)

### Why 90-Day Window?
- Matches Google Ads default click-through attribution window
- Balances data volume vs. relevance
- Aligns with typical buyer evaluation period
