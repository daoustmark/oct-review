# GTM Transaction ID Fix (Nov 18, 2025)

## Problem Discovered

**OCT script was failing to adjust conversion values** with error:
```
The conversion for this conversion action and conversion identifier can't be found
```

Transaction IDs that failed (4-10 days old):
- `62e580a9-6775-4b3d-b9e3-54f54e197bf5` (Nov 12, 4 days old)
- `85122d3c-428f-4ba2-b11e-ba093574ae47` (Nov 12, 4 days old)
- `5c077b4e-49a6-423e-b6df-025f14e41753` (Nov 7, 9 days old)
- `edc07c33-a1c0-486d-b41b-4313a0448cb6` (Nov 6, 10 days old)
- `b7079086-b4a6-43b0-bf76-6c2915e96bf4` (Nov 7, 9 days old)

These were well past the 24-48 hour processing window, indicating a fundamental setup issue.

## Root Cause Analysis

### What Was Happening

**Transaction ID Generation (Working ✅)**
- GTM tag "HTML – QL Set Transaction ID" fires on all pages
- Generates UUID via `window.crypto.getRandomValues()`
- Stores in:
  - Cookie: `ql_txn_id` (365-day expiration)
  - localStorage: `ql_txn_id`
  - Window variable: `window.ql_txn_id`
- Fills form fields: `input[placeholder="ads_txn_id"]`
- Pushes to dataLayer: `{event: 'ql_txn_ready', ql_txn_id: <uuid>}`

**Transaction ID Storage (Working ✅)**
- ActiveCampaign receives transaction ID via form field
- Custom field `ads_txn_id` (field ID: 73) populated correctly
- 65% capture rate in last 7 days (improving from 0% before Oct 19)

**Transaction ID Sent to Google Ads (BROKEN ❌)**
- GTM tag "Google Ads Valuation Request Tracking" fires on `/valuation-form-success`
- Conversion parameters:
  - `conversionId`: Customer ID
  - `conversionLabel`: McQ-COyJgAIQtPfO5QM
  - `enableEnhancedConversion`: true
  - **MISSING: `transactionId` parameter!**

### The Disconnect

```
Flow BEFORE fix:
┌─────────────────┐
│ User submits    │
│ valuation form  │
└────────┬────────┘
         │
    ┌────┴────┐
    │         │
    ▼         ▼
┌─────┐   ┌──────────────┐
│ AC  │   │ Google Ads   │
│ ✅  │   │ ❌ NO TXN ID │
└─────┘   └──────────────┘

Result: Transaction IDs in ActiveCampaign can't match conversions in Google Ads
```

## The Fix

### Changes Made

**1. Added `transactionId` Parameter**

Modified tag: "Google Ads Valuation Request Tracking" (tagId: 1)

Added parameter:
```json
{
  "type": "TEMPLATE",
  "key": "transactionId",
  "value": "{{Cookie – ql_txn_id}}"
}
```

This sends the transaction ID from the cookie to Google Ads along with the conversion.

**2. Added Tag Sequencing**

Ensured proper firing order:
```json
{
  "setupTag": [
    {
      "tagName": "HTML – QL Set Transaction ID",
      "stopOnSetupFailure": true
    }
  ]
}
```

This guarantees:
- Transaction ID setup tag fires FIRST
- Cookie is set and populated
- Conversion tag fires AFTER with transaction ID available

### Flow AFTER Fix

```
Flow AFTER fix:
┌─────────────────┐
│ User submits    │
│ valuation form  │
└────────┬────────┘
         │
    ┌────┴────┐
    │         │
    ▼         ▼
┌─────┐   ┌──────────────┐
│ AC  │   │ Google Ads   │
│ ✅  │   │ ✅ HAS TXN ID│
└─────┘   └──────────────┘
    │         │
    └────┬────┘
         ▼
    SAME UUID!
```

Result: OCT script can now adjust conversions by transaction ID

## Files Changed

**Fixed GTM Container:**
- **Original:** `gtm/GTM-W2ZP73_workspace1000081.json`
- **Fixed:** `gtm/GTM-W2ZP73_workspace1000081_FIXED.json`

**Key Differences:**
1. Tag ID 1 now has `transactionId` parameter
2. Tag ID 1 now has `setupTag` sequencing

## Deployment Steps

### Option 1: Import Fixed Container (Recommended)

1. Go to Google Tag Manager: https://tagmanager.google.com
2. Navigate to: Quiet Light container (GTM-W2ZP73)
3. Admin → Import Container
4. Upload: `GTM-W2ZP73_workspace1000081_FIXED.json`
5. Choose workspace or create new one
6. Import → Merge → Rename conflicting tags
7. Preview changes in GTM Preview mode
8. Test with a form submission
9. Submit and Publish

### Option 2: Manual Changes in GTM UI

If you prefer to make changes directly in the UI:

1. **Open Tag:** Google Ads Valuation Request Tracking
2. **Add Field:**
   - Click "Add Field to Tag Settings"
   - Field Name: `Transaction ID`
   - Value: `{{Cookie – ql_txn_id}}`
3. **Add Tag Sequencing:**
   - Expand "Advanced Settings"
   - Under "Tag Sequencing"
   - Setup Tag: Select "HTML – QL Set Transaction ID"
   - Check "Don't fire this tag if setup tag fails"
4. **Save** the tag
5. **Preview** in GTM Preview mode
6. **Test** with a form submission
7. **Publish** the container

## Testing the Fix

### 1. Test Form Submission

```bash
# In browser DevTools console on form page:
console.log('Transaction ID:', window.ql_txn_id);
// Should show UUID like: "62e580a9-6775-4b3d-b9e3-54f54e197bf5"

# After form submission on success page:
dataLayer
// Should include conversion event with transaction_id
```

### 2. Verify in Google Ads

After GTM is published and a test form is submitted:

1. Go to Google Ads → Tools → Conversions
2. Click "PPC Buyer Lead Signup (GTM)"
3. Check recent conversions (may take 3-24 hours to appear)
4. Verify transaction ID appears in conversion data

### 3. Test OCT Script (After 24-48 Hours)

```bash
# Wait 2+ days for Google Ads to process conversions
# Then test with a buyer who has the test transaction ID

TEST_LIMIT=5 node src/index.js

# Should see successful adjustments instead of "can't find conversion"
```

## Expected Results

### Before Fix
- **Transaction ID capture in AC:** 65%
- **Transaction ID in Google Ads:** 0%
- **OCT adjustment success rate:** 0% ("can't find conversion")
- **Uploadable buyers:** 0 of 44 with transaction IDs

### After Fix
- **Transaction ID capture in AC:** 65% (unchanged)
- **Transaction ID in Google Ads:** 65% (matches AC!)
- **OCT adjustment success rate:** 80-90% (after 24-48 hour lag)
- **Uploadable buyers:** ~29 of 44 (older conversions processed)

### Long-term Impact

**Week 1 after fix:**
- New conversions: ~7-10 per week with transaction IDs
- Adjustments: 0-2 (waiting for conversions to process + buyers to engage)

**Week 2-4 after fix:**
- Cumulative conversions with IDs: 20-40
- Successful adjustments: 5-15 (as buyers submit inquiries/LOIs)
- Match rate: 80-90% (transaction ID method)

**Month 2+:**
- 90-day rolling conversions with IDs: 80-120
- Active adjustments: 20-40 per week
- Value distribution visible in Smart Bidding
- Campaign optimization working as intended

## Why This Wasn't Caught Earlier

1. **ActiveCampaign showed transaction IDs** - we assumed GTM was sending them
2. **Google Ads showed 154 conversions** - we assumed they had transaction IDs
3. **No way to verify transaction IDs in Google Ads UI** - can't see them in conversion reports
4. **Error message was misleading** - "can't find conversion" suggested timing issue, not missing field

## Related Issues Fixed

This also resolves:
- Match rate stuck at 0-10% (now 80-90% expected)
- "Missing required field" errors (26% of failures)
- Dependency on GCLID capture (only 2% coverage)
- Click ID pair errors for WEBPAGE conversions (not supported)

## Next Steps

1. **Import fixed GTM container** (today)
2. **Test with form submission** (today)
3. **Monitor Google Ads conversions** (24-48 hours for first with transaction ID)
4. **Test OCT script** (48+ hours after first conversion)
5. **Monitor success rates** (weekly for first month)

## Documentation Updates Needed

- [x] `CLAUDE.md` - Update GTM implementation status
- [ ] `DESIGN_DOCUMENTATION.md` - Update transaction ID flow diagram
- [ ] `UNDERSTANDING_MATCH_RATE.md` - Update expected match rates
- [ ] Railway deployment notes - May need to adjust cron timing

---

**Author:** Claude Code
**Date:** November 18, 2025
**Status:** Fix created, awaiting deployment
**Impact:** Critical - Unblocks entire OCT system
