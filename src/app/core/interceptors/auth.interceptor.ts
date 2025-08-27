import { HttpInterceptorFn, HttpRequest, HttpHandlerFn, HttpErrorResponse } from '@angular/common/http';
import { catchError } from 'rxjs/operators';
import { throwError } from 'rxjs';

// Interceptor: attach Bearer token to all API calls except auth endpoints
export const authInterceptor: HttpInterceptorFn = (req: HttpRequest<unknown>, next: HttpHandlerFn) => {
  const token = localStorage.getItem('token');
  const isApi = req.url.startsWith('https://localhost:7188/api/');
  const isAuth = /\/api\/Auth\//i.test(req.url);

  if (token && isApi && !isAuth && !req.headers.has('Authorization')) {
    req = req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  }

  return next(req).pipe(
    catchError((err: any) => {
      if (err instanceof HttpErrorResponse) {
        if (err.status === 401) {
          // Optional: auto logout or emit event; minimal implementation here
          console.warn('[AuthInterceptor] 401 Unauthorized for', req.url);
        } else if (err.status === 403) {
          console.warn('[AuthInterceptor] 403 Forbidden for', req.url);
        }
      }
      return throwError(() => err);
    })
  );
};
