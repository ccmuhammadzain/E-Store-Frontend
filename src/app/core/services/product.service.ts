// product.service.ts
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class InventoryService {
  private apiUrl = `${environment.apiBaseUrl}/api/Products`;

  constructor(private http: HttpClient) {}

  // ---------- Mapping Layer (PascalCase -> camelCase fallback) ----------
  private mapProduct(p: any): ProductDto {
    if (!p) return p;
    return {
      id: p.id ?? p.Id,
      title: p.title ?? p.Title,
      category: p.category ?? p.Category,
      brand: p.brand ?? p.Brand,
      price: p.price ?? p.Price,
      stock: p.stock ?? p.Stock,
      productImage: p.productImage ?? p.ProductImage,
      ownerId: p.ownerId ?? p.OwnerId,
      ownerUsername: p.ownerUsername ?? p.OwnerUsername,
  ownerLevel: p.ownerLevel ?? p.OwnerLevel,
      createdAt: p.createdAt ?? p.CreatedAt,
      updatedAt: p.updatedAt ?? p.UpdatedAt,
    } as ProductDto;
  }

  private mapArray(list: any[]): ProductDto[] { return (list || []).map(p => this.mapProduct(p)); }

  // ---------- Public listing (storefront / customers) ----------
  // Backend state: GET /api/Products is public.
  getPublicProducts(): Observable<ProductDto[]> {
    return this.http.get<any[]>(this.apiUrl).pipe(
      map(arr => this.mapArray(arr)),
      catchError(err => {
        console.error('[Products] public load failed', err);
        return throwError(() => err);
      })
    );
  }

  // Backcompat alias (older components may call getAllProducts or getInventory())
  getAllProducts(): Observable<ProductDto[]> { return this.getPublicProducts(); }
  getInventory(): Observable<ProductDto[]> { return this.getPublicProducts(); }

  // ---------- Authenticated inventory ----------
  // /mine now returns ONLY the caller's products for Admin/Seller; SuperAdmin may still use /all for global view.
  getInventoryProducts(): Observable<ProductDto[]> {
    return this.http.get<any[]>(`${this.apiUrl}/mine`).pipe(
      map(arr => this.mapArray(arr)),
      catchError(err => {
        console.error('[Products] inventory load failed', err);
        return throwError(() => err);
      })
    );
  }
  // SuperAdmin-only global list (backend guarded)
  getAllAdminProducts(): Observable<ProductDto[]> {
    return this.http.get<any[]>(`${this.apiUrl}/all`).pipe(
      map(arr => this.mapArray(arr)),
      catchError(err => {
        console.error('[Products] global admin load failed', err);
        return throwError(() => err);
      })
    );
  }
  // Backcompat names
  getMyInventory(): Observable<ProductDto[]> { return this.getInventoryProducts(); }

  // ---------- CRUD (auth required) ----------
  addProduct(product: Partial<ProductDto>): Observable<ProductDto> {
    // Ensure numeric coercion & omit disallowed owner fields
    const { ownerId, ownerUsername, id, ...body } = product || {};
    if ((body as any).price != null) (body as any).price = Number((body as any).price);
    if ((body as any).stock != null) (body as any).stock = Number((body as any).stock);
    return this.http.post<any>(this.apiUrl, body).pipe(map(r => this.mapProduct(r)));
  }

  updateProduct(id: number, product: Partial<ProductDto>): Observable<ProductDto> {
    const { ownerId, ownerUsername, id: _drop, ...body } = product || {};
    if ((body as any).price != null) (body as any).price = Number((body as any).price);
    if ((body as any).stock != null) (body as any).stock = Number((body as any).stock);
    return this.http.put<any>(`${this.apiUrl}/${id}`, body).pipe(map(r => this.mapProduct(r)));
  }

  deleteProduct(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`);
  }

  // ---------- Single product (detail) ----------
  getProduct(id: number): Observable<ProductDto> {
    return this.http.get<any>(`${this.apiUrl}/${id}`).pipe(
      map(r => this.mapProduct(r)),
      catchError(err => {
        // propagate for caller to decide (403/404 expected for restricted access)
        return throwError(() => err);
      })
    );
  }
}

export interface ProductDto {
  id: number;
  title: string;
  category: string;
  brand?: string;
  price: number;
  stock: number;
  productImage?: string;
  ownerId: number;
  ownerUsername: string;
  ownerLevel?: number;
  createdAt?: string;
  updatedAt?: string;
}
