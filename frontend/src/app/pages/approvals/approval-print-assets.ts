// חתימות ורקע של סוג אישור — משותף לתצוגה המקדימה ולכל מסכי ההדפסה.

export interface ApprovalSignerView {
  id: number;
  title: string;
  image_url: string | null;
}

export const DEFAULT_APPROVAL_BACKGROUND = '/blank-background.png';

// החותמות שנבחרו לסוג האישור, לפי הסדר שנבחר
export function approvalSigners(type: { signers?: ApprovalSignerView[] } | null | undefined): ApprovalSignerView[] {
  return Array.isArray(type?.signers) ? type!.signers.filter(Boolean) : [];
}

// הרקע שהועלה לסוג האישור, ואם לא הועלה — נייר המכתבים הקבוע של הסמינר
export function approvalBackgroundUrl(type: { background_url?: string | null } | null | undefined): string {
  return type?.background_url || DEFAULT_APPROVAL_BACKGROUND;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]!);
}

// בלוקי החתימות לתחתית האישור המודפס: תמונת חתימה (אם הועלתה) ומתחתיה שם החותמת
export function signaturesHtml(
  type: { signers?: ApprovalSignerView[] } | null | undefined,
  assetUrl: (path: string) => string,
): string {
  return approvalSigners(type).map(signer => `
<div class="ap-sig">
${signer.image_url ? `<img src="${escapeHtml(assetUrl(signer.image_url))}" class="ap-sig-img" alt="">` : '<div class="ap-sig-space"></div>'}
<div class="ap-sig-name">${escapeHtml(signer.title)}</div>
</div>`).join('');
}

// עיצוב משותף לבלוקי החתימות בחלון ההדפסה
export const SIGNATURES_PRINT_CSS = `
.ap-footer { margin-top: 14mm; display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: flex-end; gap: 6mm 8mm; padding-left: 28mm; }
.ap-sig { display: flex; flex-direction: column; align-items: center; min-width: 22mm; }
.ap-sig-img { height: 46px; width: auto; max-width: 40mm; object-fit: contain; }
.ap-sig-space { height: 46px; }
.ap-sig-name { font-size: 0.68rem; color: #444; margin-top: 3px; text-align: center; }
`;
