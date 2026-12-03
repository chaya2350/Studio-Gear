import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, Observable, shareReplay, tap, throwError } from 'rxjs';
import { AuthService } from './auth.service';

export interface Favorite { item_type: 'student' | 'equipment'; item_id: string; created_at: string; }
export interface StaffNote { id: number; item_type: 'student' | 'equipment'; item_id: string; body: string; created_at: string; author_name: string; }
export interface ActivityItem { id: number; action: string; item_type: string; item_id: string; details: string; created_at: string; user_name: string | null; }

@Injectable({ providedIn: 'root' })
export class WorkspaceService {
  readonly favorites = signal<Favorite[]>([]);
  private favoritesRequest: Observable<Favorite[]> | null = null;
  private favoritesUserId: number | null = null;
  constructor(private http: HttpClient, private auth: AuthService) { }

  loadFavorites(): Observable<Favorite[]> {
    return this.http.get<Favorite[]>('/api/favorites').pipe(tap(items => this.favorites.set(items)));
  }

  /**
   * טוען את המועדפים פעם אחת לכל משתמשת, כדי שכפתורי הכוכב ידעו מה כבר מסומן.
   * החלפת משתמשת באותו דפדפן טוענת מחדש, וכשל בטעינה לא נשמר במטמון.
   */
  ensureFavoritesLoaded(): Observable<Favorite[]> {
    const userId = this.auth.user()?.id ?? null;
    if (!this.favoritesRequest || this.favoritesUserId !== userId) {
      this.favoritesUserId = userId;
      this.favorites.set([]);
      this.favoritesRequest = this.loadFavorites().pipe(
        catchError(error => {
          this.favoritesRequest = null;
          return throwError(() => error);
        }),
        shareReplay(1)
      );
    }
    return this.favoritesRequest;
  }
  isFavorite(type: Favorite['item_type'], id: string | number): boolean {
    return this.favorites().some(item => item.item_type === type && item.item_id === String(id));
  }
  toggleFavorite(type: Favorite['item_type'], id: string | number): Observable<unknown> {
    const itemId = String(id);
    if (this.isFavorite(type, itemId)) {
      return this.http.delete(`/api/favorites/${type}/${encodeURIComponent(itemId)}`).pipe(
        tap(() => this.favorites.update(list => list.filter(item => !(item.item_type === type && item.item_id === itemId)))));
    }
    return this.http.post('/api/favorites', { item_type: type, item_id: itemId }).pipe(
      tap(() => this.favorites.update(list => [{ item_type: type, item_id: itemId, created_at: new Date().toISOString() }, ...list])));
  }
  getNotes(type: 'student' | 'equipment', id: string | number) {
    return this.http.get<StaffNote[]>('/api/notes', { params: { item_type: type, item_id: String(id) } });
  }
  getStudentActivity(id: string | number) {
    return this.http.get<ActivityItem[]>(`/api/students/${encodeURIComponent(String(id))}/activity`);
  }
  addNote(type: 'student' | 'equipment', id: string | number, body: string) {
    return this.http.post<{ id: number }>('/api/notes', { item_type: type, item_id: String(id), body });
  }
  getActivity() { return this.http.get<ActivityItem[]>('/api/activity'); }
}
