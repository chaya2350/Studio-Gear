import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { AuthService } from './services/auth.service';
import { BrandingService } from './services/branding.service';
import { loadingInterceptor } from './services/loading.interceptor';
import { demoExpiredInterceptor } from './services/demo-expired.interceptor';
import { demoJournalInterceptor } from './services/demo-journal.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([loadingInterceptor, demoExpiredInterceptor, demoJournalInterceptor])),
    provideAppInitializer(() => inject(BrandingService).load()),
    provideAppInitializer(() => inject(AuthService).loadUser()),
  ],
};
