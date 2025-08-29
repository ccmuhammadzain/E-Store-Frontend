import { Component, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService, AdminUserDto, SellerOrderMetricDto } from '../../core/services/admin.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';

@Component({
  selector: 'app-admin-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-panel.component.html',
  styles: [`:host{display:block;}`]
})
export class AdminPanelComponent implements OnInit {
  loading = signal(true);
  search = signal('');
  admins = signal<(AdminUserDto & { metrics?: any })[]>([]);
  expanded = signal<Set<number>>(new Set());
  metricsMissing = signal(false);
  actionBusy = signal<Set<number>>(new Set());
  private confirmMap = new Map<string, number>();
  confirmKeys = signal<Set<string>>(new Set());
  private confirmWindowMs = 5000;
  activeFilter = signal<'all' | 'active' | 'inactive'>('all');

  // Aggregates
  hasMetrics = computed(() => this.admins().some(a => !!a.metrics));
  aggregate = computed(() => {
    const base = { totalOrders:0, paidOrders:0, pendingOrders:0, canceledOrders:0, totalRevenue:0, pendingRevenue:0 };
    this.admins().forEach(a => {
      if (a.metrics) {
        base.totalOrders += a.metrics.totalOrders || 0;
        base.paidOrders += a.metrics.paidOrders || 0;
        base.pendingOrders += a.metrics.pendingOrders || 0;
        base.canceledOrders += a.metrics.canceledOrders || 0;
        base.totalRevenue += a.metrics.totalRevenue || 0;
        base.pendingRevenue += a.metrics.pendingRevenue || 0;
      }
    });
    return base;
  });

  constructor(
    private adminService: AdminService,
    private auth: AuthService,
    private toast: ToastService
  ) {}

  ngOnInit(): void {
    this.load();
  }

  canView(): boolean { return this.auth.isSuperAdmin(); }

  load() {
    this.loading.set(true);
    this.adminService.getAdminsWithMetricsSafe().subscribe({
      next: res => {
        let items = res.items;
        if (res.metrics404) {
          // Provide zeroed placeholder metrics so UI can still show structure
            items = items.map(a => ({
              ...a,
              metrics: {
                sellerId: a.id,
                totalOrders: 0,
                paidOrders: 0,
                pendingOrders: 0,
                canceledOrders: 0,
                totalRevenue: 0,
                pendingRevenue: 0,
                lastPaidAt: null
              } as SellerOrderMetricDto
            }));
          this.metricsMissing.set(true);
        } else {
          this.metricsMissing.set(false);
        }
        this.admins.set(items);
        if (res.admins404) this.toast.warning('Admins endpoint (GET /api/Users/admins) not implemented yet');
        if (res.metrics404) this.toast.warning('Metrics endpoint (GET /api/Admins/metrics) not implemented yet');
        this.loading.set(false);
      },
      error: err => {
        this.toast.error('Failed loading admin data');
        this.loading.set(false);
        console.error(err);
      }
    });
  }

  toggle(id: number) {
    const clone = new Set(this.expanded().values());
    clone.has(id) ? clone.delete(id) : clone.add(id);
    this.expanded.set(clone);
  }

  filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    let list = this.admins();
    if (this.activeFilter() === 'active') list = list.filter(a => a.isActive !== false);
    else if (this.activeFilter() === 'inactive') list = list.filter(a => a.isActive === false);
    if (!term) return list;
    return list.filter(a => [a.username, a.email, a.role].some(v => v?.toLowerCase().includes(term)));
  });

  private markBusy(id: number, add: boolean) {
    const set = new Set(this.actionBusy().values());
    add ? set.add(id) : set.delete(id);
    this.actionBusy.set(set);
  }

  private confirm(key: string, message: string): boolean {
    const now = Date.now();
    const existing = this.confirmMap.get(key);
    if (existing && now - existing < this.confirmWindowMs) {
      this.confirmMap.delete(key);
      const clone = new Set(this.confirmKeys().values());
      clone.delete(key); this.confirmKeys.set(clone);
      return true;
    }
    this.confirmMap.set(key, now);
    this.toast.warning(message + ' (click again to confirm)');
    const clone = new Set(this.confirmKeys().values()); clone.add(key); this.confirmKeys.set(clone);
    setTimeout(() => {
      const t = this.confirmMap.get(key);
      if (t && Date.now() - t >= this.confirmWindowMs) {
        this.confirmMap.delete(key);
        const c2 = new Set(this.confirmKeys().values());
        if (c2.delete(key)) this.confirmKeys.set(c2);
      }
    }, this.confirmWindowMs + 200);
    return false;
  }

  isConfirm(prefix: string, id: number) { return this.confirmKeys().has(`${prefix}_${id}`); }

  deactivate(a: AdminUserDto) {
    if (a.isActive === false) return; // already inactive
    if (!this.confirm(`deact_${a.id}`, `Deactivate ${a.username}?`)) return;
    this.markBusy(a.id, true);
    this.adminService.deactivateUser(a.id).subscribe({
      next: () => {
        this.admins.set(this.admins().map(x => x.id === a.id ? { ...x, isActive: false, deactivatedAt: new Date().toISOString() } : x));
        this.toast.success(`${a.username} deactivated`);
        this.markBusy(a.id, false);
      },
      error: err => {
        console.error(err);
        this.toast.error('Deactivate failed');
        this.markBusy(a.id, false);
      }
    });
  }

  activate(a: AdminUserDto) {
    if (a.isActive !== false) return; // already active
    if (!this.confirm(`act_${a.id}`, `Activate ${a.username}?`)) return;
    this.markBusy(a.id, true);
    this.adminService.activateUser(a.id).subscribe({
      next: () => {
        this.admins.set(this.admins().map(x => x.id === a.id ? { ...x, isActive: true, deactivatedAt: undefined } : x));
        this.toast.success(`${a.username} activated`);
        this.markBusy(a.id, false);
      },
      error: err => {
        console.error(err);
        this.toast.error('Activation failed');
        this.markBusy(a.id, false);
      }
    });
  }

  promote(a: AdminUserDto) {
    if (this.actionBusy().has(a.id)) return;
    this.markBusy(a.id, true);
    this.adminService.promoteUser(a.id).subscribe({
      next: res => {
        this.admins.set(this.admins().map(x => x.id === a.id ? { ...x, level: res.level } : x));
        this.toast.success(`${a.username} promoted to level ${res.level}`);
        this.markBusy(a.id, false);
      },
      error: err => {
        console.error(err);
        this.toast.error('Promote failed');
        this.markBusy(a.id, false);
      }
    });
  }

  demote(a: AdminUserDto) {
    if (this.actionBusy().has(a.id) || (a.level ?? 1) <= 1) return;
    this.markBusy(a.id, true);
    this.adminService.demoteUser(a.id).subscribe({
      next: res => {
        this.admins.set(this.admins().map(x => x.id === a.id ? { ...x, level: res.level } : x));
        this.toast.success(`${a.username} demoted to level ${res.level}`);
        this.markBusy(a.id, false);
      },
      error: err => {
        console.error(err);
        this.toast.error('Demote failed');
        this.markBusy(a.id, false);
      }
    });
  }

  resetPassword(a: AdminUserDto) { this.toast.info('Reset password coming soon'); }

  setFilter(f: 'all' | 'active' | 'inactive') { this.activeFilter.set(f); }
}
