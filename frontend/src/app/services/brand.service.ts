import { HttpClient } from '@angular/common/http';
import { Injectable, computed, signal } from '@angular/core';

export interface BrandInfo {
  demo: boolean;
  systemName?: string;
  orgName?: string;
  logoText?: string;
  contactEmail?: string;
  tagline?: string;
  expiresAt?: string | null;
}

// שם הסמינר והמיתוג המוצגים במערכת. בגרסת ניסיון השרת מחזיר שם ניטרלי ומועד תפוגה.
const DEFAULT_BRAND = {
  shortName: 'סמינר גור',
  fullName: 'סמינר גור ירושלים',
  officialName: 'סמינר בית יעקב גור ירושלים'
};

@Injectable({ providedIn: 'root' })
export class BrandService {
  readonly info = signal<BrandInfo>({ demo: false });
  readonly loaded = signal(false);
  readonly isDemo = computed(() => this.info().demo);
  readonly shortName = computed(() => this.info().demo ? this.info().orgName || '' : DEFAULT_BRAND.shortName);
  readonly fullName = computed(() => this.info().demo ? this.info().orgName || '' : DEFAULT_BRAND.fullName);
  readonly officialName = computed(() => this.info().demo ? this.info().orgName || '' : DEFAULT_BRAND.officialName);
  readonly daysLeft = computed(() => {
    const expires = this.info().expiresAt;
    if (!expires) return null;
    return Math.max(0, Math.ceil((Date.parse(expires) - Date.now()) / 86400000));
  });

  private request: Promise<BrandInfo> | null = null;

  constructor(private http: HttpClient) {}

  load(): Promise<BrandInfo> {
    if (!this.request) {
      this.request = new Promise(resolve => {
        this.http.get<BrandInfo>('/api/public/brand').subscribe({
          next: info => {
            this.info.set(info);
            this.loaded.set(true);
            if (info.demo) document.title = `${info.systemName} · גרסת ניסיון`;
            resolve(info);
          },
          error: () => {
            this.loaded.set(true);
            resolve(this.info());
          }
        });
      });
    }
    return this.request;
  }
}
