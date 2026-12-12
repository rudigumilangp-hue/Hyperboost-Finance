/**
 * Consistent timezone-safe date helper utilities for regional branch data
 * Prevents timezone shifting or 1-day drift when fetching UTC-serialized values from Google Sheets.
 */

// Format or adjust date to YYYY-MM-DD in Asia/Jakarta timezone
export const normalizeDate = (dateStr: string): string => {
  if (!dateStr) return '';
  
  // If already matches exact YYYY-MM-DD pattern and does not contain zone indicators (T, Z, space), return as-is
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr;
  }
  
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) {
      return dateStr.substring(0, 10);
    }
    
    // Cast and format target UTC/offset ISO datetime precisely to Asia/Jakarta (GMT+7)
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(d);
  } catch (error) {
    return dateStr.substring(0, 10);
  }
};

// Returns today's YYYY-MM-DD in Asia/Jakarta timezone
export const getTodayStr = (): string => {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date());
  } catch (error) {
    return new Date().toISOString().substring(0, 10);
  }
};
