# Conversion Adjustments - How Value Changes Are Handled

## Overview

The system now properly handles conversion value changes using Google Ads **Conversion Adjustments API**. This ensures accurate tracking when buyer values increase or decrease over time without creating duplicate conversions.

---

## How It Works

### First Upload (New Buyer)
When a buyer is first uploaded to Google Ads:

```
Buyer added to list → $50 (new lead, no activity yet)
→ Upload as NEW conversion
→ State file: mark as uploaded with value $50
```

### Value Increases (Upward Adjustment)
When a buyer's value increases (e.g., they make inquiries):

```
Day 15: Buyer makes 3 inquiries → Value changes $50 → $150
→ Upload as ADJUSTMENT (restatement)
→ Google Ads updates the original conversion to $150
→ State file: update value to $150
```

### Value Decreases (Downward Adjustment)
When a buyer's value decreases (e.g., becomes a dead lead):

```
Day 45: No LOI, dead lead → Value changes $150 → $0.01
→ Upload as ADJUSTMENT (restatement)
→ Google Ads updates the original conversion to $0.01
→ State file: update value to $0.01
```

---

## Technical Implementation

### Separating New vs Changed Buyers

**In `src/lib/googleAds.js`:**
```javascript
// Separate based on presence of previous_value
const newBuyers = buyers.filter(b => !b.previous_value);      // First upload
const adjustedBuyers = buyers.filter(b => b.previous_value);  // Value changed
```

### New Conversion Upload

**API:** `uploadClickConversions()`
```javascript
{
  conversion_action: "customers/4129569793/conversionActions/7314050154",
  conversion_date_time: "2025-09-15T10:30:00-05:00",  // When buyer was added
  conversion_value: 50,
  currency_code: "USD",
  user_identifiers: [
    { hashed_email: "sha256_hash" }
  ]
}
```

### Conversion Adjustment Upload

**API:** `uploadConversionAdjustments()`
```javascript
{
  conversion_action: "customers/4129569793/conversionActions/7314050154",
  adjustment_type: "RESTATEMENT",
  adjustment_date_time: "2025-10-12T12:00:00Z",      // When adjustment is made (now)
  conversion_date_time: "2025-09-15T10:30:00-05:00", // Original conversion time
  restatement_value: {
    adjusted_value: 150,  // New value
    currency_code: "USD"
  },
  user_identifiers: [
    { hashed_email: "sha256_hash" }
  ]
}
```

**Key Differences:**
- `adjustment_type: "RESTATEMENT"` - Tells Google Ads this is an adjustment, not a new conversion
- `adjustment_date_time` - Current timestamp (when we're making the adjustment)
- `conversion_date_time` - Original conversion timestamp (links to existing conversion)
- `restatement_value` - New adjusted value

---

## State Tracking

**State File Format (`data/state.json`):**
```json
{
  "last_run": "2025-10-12T12:00:00Z",
  "buyers": {
    "buyer@example.com": {
      "date_added": "2025-09-15T10:30:00Z",
      "last_sent_value": 150,           // Current value in Google Ads
      "inquiry_count": 3,
      "has_loi": false,
      "last_upload_date": "2025-10-12T12:00:00Z"
    }
  }
}
```

**Change Detection (`src/lib/state.js`):**
```javascript
findChangedBuyers(buyers) {
  for (const buyer of buyers) {
    const existingState = this.getBuyer(buyer.email);

    // New buyer or value changed
    if (!existingState || existingState.last_sent_value !== buyer.conversion_value) {
      changedBuyers.push({
        ...buyer,
        previous_value: existingState?.last_sent_value || null,  // null = new buyer
        is_new: !existingState,
      });
    }
  }
}
```

---

## Example Scenarios

### Scenario 1: New Buyer Progresses to LOI

```
Day 1: Buyer joins list
→ Upload: NEW conversion, value $50
→ State: last_sent_value = 50

Day 10: Buyer makes 1 inquiry
→ Upload: ADJUSTMENT, $50 → $50 (no change, inquiry count insufficient)
→ State: last_sent_value = 50 (unchanged)

Day 20: Buyer makes 3 inquiries
→ Upload: ADJUSTMENT, $50 → $150
→ State: last_sent_value = 150

Day 45: Buyer signs LOI
→ Upload: ADJUSTMENT, $150 → $500
→ State: last_sent_value = 500
```

**Result in Google Ads:**
- 1 conversion with final value $500
- Value history: $50 → $150 → $500

### Scenario 2: New Buyer Becomes Dead Lead

```
Day 1: Buyer joins list
→ Upload: NEW conversion, value $50
→ State: last_sent_value = 50

Day 31: No activity, buyer becomes dead lead
→ Upload: ADJUSTMENT, $50 → $0.01
→ State: last_sent_value = 0.01

Day 60: Buyer makes inquiry (reactivated!)
→ Upload: ADJUSTMENT, $0.01 → $50
→ State: last_sent_value = 50
```

**Result in Google Ads:**
- 1 conversion with current value $50
- Value history: $50 → $0.01 → $50

### Scenario 3: Multiple Daily Runs

```
Run 1 (Day 1): 647 new buyers
→ Upload: 647 NEW conversions

Run 2 (Day 2): 647 existing + 5 new
→ Upload: 5 NEW conversions
→ Upload: 0 ADJUSTMENTS (no value changes yet)

Run 3 (Day 15): 652 existing + 10 new, 25 with value changes
→ Upload: 10 NEW conversions
→ Upload: 25 ADJUSTMENTS (buyers made inquiries)

Run 4 (Day 45): 662 existing + 8 new, 100 with value changes
→ Upload: 8 NEW conversions
→ Upload: 100 ADJUSTMENTS (50 upward, 50 downward)
```

---

## Log Output

**Production Run with Adjustments:**
```
[INFO] Step 6: Uploading to Google Ads
[INFO] Uploading conversions to Google Ads {
  total: 120,
  new_conversions: 20,
  adjustments: 100,
  batch_size: 50
}

[INFO] Uploading 20 new conversions
[INFO] Processing batch 1 of 1 (new conversions)

[INFO] Uploading 100 conversion adjustments
[INFO] Processing batch 1 of 2 (adjustments)
[DEBUG] Uploading conversion adjustment {
  email: "buyer@example.com",
  previous_value: 50,
  new_value: 150,
  change: "increase"
}
[INFO] Processing batch 2 of 2 (adjustments)

[INFO] Conversion upload complete {
  total: 120,
  successful: 120,
  failed: 0,
  new_conversions: 20,
  adjustments_success: 100,
  adjustments_failed: 0
}
```

---

## Benefits

### 1. Accurate Conversion Count
- **Without adjustments:** Each value change creates a new conversion
  - Day 1: $50 conversion
  - Day 15: $150 conversion (duplicate!)
  - Day 45: $500 conversion (triplicate!)
  - **Result:** 3 conversions for 1 buyer ❌

- **With adjustments:** Same conversion, updated value
  - Day 1: $50 conversion
  - Day 15: Update to $150 (adjustment)
  - Day 45: Update to $500 (adjustment)
  - **Result:** 1 conversion with accurate value ✅

### 2. Proper Attribution
- Google Ads sees the progression of value over time
- Maintains connection to original ad click
- No false inflation of conversion counts

### 3. Handles Both Directions
- **Upward:** Buyer engagement increases → value goes up
- **Downward:** Buyer becomes dead lead → value goes down
- Both use same adjustment mechanism

### 4. State Consistency
- State file always reflects what's in Google Ads
- Easy to audit and verify
- No drift between local state and Google Ads

---

## Monitoring

**Check for adjustment success:**
```bash
# Look for these log messages
[INFO] Uploading X conversion adjustments
[INFO] adjustments_success: X
[INFO] adjustments_failed: 0
```

**Check for errors:**
```bash
# Look for adjustment failures
[ERROR] Failed to upload conversion adjustment
[INFO] adjustments_failed: X
```

**Verify in Google Ads:**
1. Go to Conversions → Conversion Actions
2. Select your conversion action
3. Check "Conversion value" over time
4. Should see value changes reflected

---

## API Limits & Performance

**Batch Sizes:**
- New conversions: 50 per batch
- Adjustments: 50 per batch
- Processed sequentially (new first, then adjustments)

**Retry Logic:**
- 3 attempts per conversion/adjustment
- Exponential backoff (2s, 4s, 8s)
- Failures logged with detailed error info

**Expected Upload Times:**
- 100 new conversions: ~15-20 seconds
- 100 adjustments: ~15-20 seconds
- Total: ~30-40 seconds for 200 operations

---

## Troubleshooting

### "Conversion not found for adjustment"

**Cause:** Trying to adjust a conversion that doesn't exist in Google Ads

**Solution:**
- Check if the buyer was uploaded before
- Verify state file has `last_sent_value`
- Ensure `conversion_date_time` matches original upload

### "Adjustment date is in the future"

**Cause:** Timezone mismatch in timestamps

**Solution:** Verify all timestamps use ISO 8601 format with timezone

### "Duplicate adjustment"

**Cause:** Adjustment already processed

**Solution:** Check state file to ensure it's tracking adjustments properly

---

## Future Enhancements

1. **GCLID-based adjustments:** When GCLID tracking is working, adjustments will be more accurate
2. **Bulk adjustment API:** Batch multiple adjustments in single request (currently sequential)
3. **Adjustment history:** Track full value history for each buyer
4. **Rollback capability:** Ability to revert erroneous adjustments

---

## References

- Google Ads API: Conversion Adjustments
  https://developers.google.com/google-ads/api/docs/conversions/upload-adjustments
- State Manager: `src/lib/state.js`
- Google Ads Client: `src/lib/googleAds.js`
- Main Workflow: `src/index.js`
