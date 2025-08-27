import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { InventoryService, ProductDto } from '../../core/services/product.service';
import { ThreeBackgroundComponent } from '../../components/three-background/three-background.component';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule, RouterModule, ThreeBackgroundComponent],
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.css'],
})
export class HomeComponent implements OnInit {
  user: any;
  bestSellers: ProductDto[] = [];
  loadingBest = false;
  bestError: string | null = null;

  constructor(private authService: AuthService, private inventory: InventoryService) {
    this.user = this.authService.getUser();
  }

  ngOnInit(): void {
    this.loadBestSellers();
  }

  private loadBestSellers() {
    this.loadingBest = true;
    this.bestError = null;
    this.inventory.getPublicProducts().subscribe({
      next: (list) => {
        // Heuristic: pick top 4 by stock descending (fallback to first 4 if missing stock)
        const sorted = [...list].sort((a,b) => (b.stock ?? 0) - (a.stock ?? 0));
        this.bestSellers = sorted.slice(0,4);
        this.loadingBest = false;
      },
      error: (err) => {
        console.error('[Home] Best sellers load failed', err);
        this.bestError = 'Unable to load best sellers';
        this.loadingBest = false;
      }
    });
  }

  // Navigation helpers
  goToShop(category?: string) {
    // Simple client navigation via location.href if router not injected separately to keep component lightweight
    if (category) {
      window.location.href = `/shop?category=${encodeURIComponent(category)}`;
    } else {
      window.location.href = '/shop';
    }
  }

  goToInventory() { window.location.href = '/inventory'; }
  goToLogin() { window.location.href = '/login'; }
  goToSignup() { window.location.href = '/signup'; }

  onBestSellerAction(p: ProductDto) {
    // For now navigate to shop with search term (could be product detail if implemented later)
    window.location.href = `/shop?q=${encodeURIComponent(p.title)}`;
  }

  get primaryCta() {
    if (!this.user) return { link: '/login', label: 'Start Shopping' };
    if (this.user.role === 'Admin') return { link: '/inventory', label: 'Start Selling' };
    return { link: '/shop', label: 'Start Shopping' };
  }
}
