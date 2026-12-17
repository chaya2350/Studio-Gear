import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { isDemoMode } from './branding.service';

// פרויקט דמו: כשהשרת מודיע שזמן ההתנסות נגמר, עוברים למסך הסיום
export const demoExpiredInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isDemoMode()) return next(request);
  const router = inject(Router);
  const auth = inject(AuthService);
  return next(request).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 403 && error.error?.code === 'demo_expired') {
        auth.user.set(null);
        auth.demoExpired.set(true);
        if (!router.url.startsWith('/demo-ended')) router.navigate(['/demo-ended']);
      }
      return throwError(() => error);
    }),
  );
};
