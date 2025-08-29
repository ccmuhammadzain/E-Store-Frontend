import { Component, OnInit } from '@angular/core';
import { InventoryService } from '../../core/services/product.service';
import { AuthService } from '../../core/services/auth.service';
import { CartService } from '../../core/services/cart.service';
import { ToastService } from '../../core/services/toast.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-inventory',
  templateUrl: './inventory.component.html',
  styleUrls: ['./inventory.component.css'],
  imports: [CommonModule, FormsModule],
})
export class InventoryComponent implements OnInit {
  products: Product[] = [];
  currentProduct: Product = {} as Product;
  showForm = false;
  isEdit = false;
  user: any = null;
  loading = false; // list loading
  saving = false;  // create/update in-flight
  deletingIds = new Set<number>(); // track optimistic deletes
  // cart managed by shared service now

  constructor(
    private inventoryService: InventoryService,
    private authService: AuthService,
    private cartService: CartService,
    private toast: ToastService
  ) {}

  ngOnInit(): void {
    this.user = this.authService.getUser(); // ✅ Get logged-in user
    this.getProducts();
    // React to future role/user changes (basic) - could subscribe to user$ if BehaviorSubject
    // (Lightweight: clear list on login role change)
    this.authService.user$.subscribe(u => {
      const newRole = u?.role;
      const oldRole = this.user?.role;
      if (newRole !== oldRole) {
        this.products = [];
        this.user = u;
        this.getProducts();
      }
    });
  }

  // ✅ Load products (Admin/Seller => /mine, SuperAdmin => all)
  getProducts(): void {
    this.loading = true;
  const superAdmin = this.authService.isSuperAdmin();
  const isAdminOrSeller = (this.authService.isAdmin() || this.authService.isSeller()) && !superAdmin;
  let obs;
  if (superAdmin) obs = this.inventoryService.getAllAdminProducts();
  else if (isAdminOrSeller) obs = this.inventoryService.getInventoryProducts();
  else obs = this.inventoryService.getPublicProducts();
    obs.subscribe({
      next: (data) => {
        this.products = (data as Product[]) || [];
        this.loading = false;
      },
      error: (err) => {
        console.error('Error fetching products:', err);
        if (err?.status === 403) this.toast.warning('Not authorized to view products');
        else this.toast.error('Failed to load products');
        this.loading = false;
      },
    });
  }

  // Helper for template banner
  isScopedView(): boolean {
    return !this.authService.isSuperAdmin() && (this.authService.isAdmin() || this.authService.isSeller());
  }

  // ✅ Open Add form (Admin only)
  openAddForm(): void {
    if (!(this.canManage())) return; // Admin/Seller/SuperAdmin

    this.currentProduct = {
      title: '',
      category: '',
      brand: '',
      price: 0,
      stock: 0,
      productImage: '',
    } as Product;
    this.isEdit = false;
    this.showForm = true;
  }

  // ✅ Open Edit form (Admin only)
  openEditForm(product: any): void {
    if (!this.canManage()) return;
    // Guard: ensure product is owned if not SuperAdmin
    if (!this.authService.isSuperAdmin() && product.ownerId && this.user?.id && product.ownerId !== this.user.id) {
      this.toast.warning('You can only edit your own product');
      return;
    }
    this.currentProduct = { ...product };
    this.isEdit = true;
    this.showForm = true;
  }

  // ✅ Save (POST/PUT) Admin only
  saveProduct(): void {
    if (!this.canManage()) return;
    if (this.saving) return;
    const payload = this.buildPayload();
    this.saving = true;
    // Debug log to inspect outgoing payload (remove in production)
    console.log('[Inventory] Submitting payload', payload);
    if (this.isEdit && this.currentProduct.id) {
      this.inventoryService.updateProduct(this.currentProduct.id, payload).subscribe({
        next: (updated) => {
          // merge in-place optimistically
            const idx = this.products.findIndex(p => p.id === this.currentProduct.id);
            if (idx > -1) this.products[idx] = { ...this.products[idx], ...(updated as any) };
          this.toast.success('Product updated');
          this.showForm = false;
          this.saving = false;
        },
        error: (err) => {
          console.error('Error updating product:', err);
          this.toast.error(this.extractErr(err, `Update failed (status ${err.status || '?'})`));
          this.saving = false;
        },
      });
    } else {
      // optimistic insert (temp negative id to help rollback if needed)
      const tempId = -(Date.now());
      const optimistic: Product = { id: tempId, ...(payload as any) };
      this.products = [optimistic, ...this.products];
      this.inventoryService.addProduct(payload).subscribe({
        next: (created) => {
          // replace temp with real
          const idx = this.products.findIndex(p => p.id === tempId);
          if (idx > -1) this.products[idx] = created as Product;
          this.toast.success('Product created');
          this.showForm = false;
          this.saving = false;
        },
        error: (err) => {
          console.error('Error saving product:', err);
          // rollback
          this.products = this.products.filter(p => p.id !== tempId);
          if (err?.status === 403) this.toast.warning('Not permitted to create products');
          else this.toast.error(this.extractErr(err, `Create failed (status ${err.status || '?'})`));
          this.saving = false;
        },
      });
    }
  }

  // ✅ Delete Admin only
  deleteProduct(id: number): void {
    if (!this.canManage()) return;
    if (this.deletingIds.has(id)) return; // already deleting
    // optimistic removal
    const snapshot = [...this.products];
    this.products = this.products.filter(p => p.id !== id);
    this.deletingIds.add(id);
    this.inventoryService.deleteProduct(id).subscribe({
      next: () => {
        this.toast.success('Product deleted');
        this.deletingIds.delete(id);
      },
      error: (err) => {
        console.error('Error deleting product:', err);
        this.products = snapshot; // rollback
  if (err?.status === 403) this.toast.warning('You cannot delete another admin\'s product');
  else if (err?.status === 404) this.toast.warning('Product not found (may belong to another admin)');
  else this.toast.error('Delete failed');
        this.deletingIds.delete(id);
      },
    });
  }

  // ✅ Add to cart for Customer
  addToCart(product: any): void {
  if (!this.authService.isCustomer()) return;
  this.cartService.addToCart(product);
  this.toast.success(`${product.title} added to cart`);
  }

  private buildPayload() {
    const { id, ownerUsername, ownerId, ...rest } = this.currentProduct as any;
    // Coerce numeric fields
    if (rest.price != null) rest.price = Number(rest.price);
    if (rest.stock != null) rest.stock = Number(rest.stock);
    return rest;
  }

  private extractErr(err: any, fallback: string): string {
    if (err?.error) {
      if (typeof err.error === 'string') return err.error;
      if (err.error?.message) return err.error.message;
      if (err.error?.errors) {
        // ASP.NET Core validation problem details
        const firstKey = Object.keys(err.error.errors)[0];
        if (firstKey) {
          const msg = err.error.errors[firstKey][0];
          if (msg) return msg;
        }
      }
    }
    return fallback;
  }

  private canManage(): boolean {
    return this.authService.isSuperAdmin?.() || this.authService.isAdmin?.() || this.authService.isSeller?.();
  }
}

// Product interface & helpers
interface Product {
  id?: number;
  title: string;
  category: string;
  brand?: string;
  price: number;
  stock: number;
  productImage?: string;
  ownerId?: number;
  ownerUsername?: string;
}

// Helper methods appended via prototype not needed; define inside component instead
// (Keeping simple internal functions below)

// Extend component prototype to keep file cohesive (alternative is inside class, but avoid clutter)
// (removed prototype helper attachments; now class-private methods)
