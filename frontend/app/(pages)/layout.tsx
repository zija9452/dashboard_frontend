'use client';

import "../globals.css"
import Link from "next/link";
import { ToastProvider } from "@/components/ui/Toast";
import SidebarLink from "@/components/SidebarLink";
import SidebarClientWrapper from "@/components/SidebarClientWrapper";
import PageHamburgerButton from "@/components/PageHamburgerButton";
import SalesmanAttendanceWidget from "@/components/SalesmanAttendanceWidget";
import ShopOrderApprovalBadge from "@/components/ShopOrderApprovalBadge";
import CashDepositBadge from "@/components/CashDepositBadge";
import BranchSwitcher from "@/components/BranchSwitcher";
import WhatsAppButton from "@/components/WhatsAppButton";
import { SidebarProvider, useSidebar } from "@/contexts/SidebarContext";
import Image from "next/image";
import { useEffect, useState } from "react";

function SidebarLayoutContent({ children }: { children: React.ReactNode }) {
  const [userRole, setUserRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { sidebarOpen, toggleSidebar } = useSidebar();

  useEffect(() => {
    const fetchUserRole = async () => {
      try {
        const response = await fetch('/api/auth/session', {
          credentials: 'include',
        });
        if (response.ok) {
          const data = await response.json();
          const role = data.user?.role || null;
          setUserRole(role);

          if (role === 'warehouse') {
            window.location.href = '/warehouse-dashboard';
            return;
          }
          if (role === 'order_booker') {
            setLoading(false);
            return;
          }
        }
        setLoading(false);
      } catch (error) {
        console.error('Error fetching user role:', error);
        setLoading(false);
      }
    };

    fetchUserRole();
  }, []);

  if (loading || userRole === 'warehouse') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-regal-yellow"></div>
      </div>
    );
  }

  return (
    <ToastProvider>
      <div className="flex  bg-white">
        <PageHamburgerButton sidebarOpen={sidebarOpen} onToggle={toggleSidebar} />
        <SidebarClientWrapper />

          <div
            id="desktop-sidebar"
            className={`fixed inset-y-0 z-30 border-r border-gray-200 border-b bg-white shadow-lg w-64 flex flex-col transition-transform duration-300 ease-in-out ${
              sidebarOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            <div className="flex flex-col flex-grow min-h-0 pt-5 pb-3">
              <Link href={"/"}>
              <div className="flex-shrink-0 px-6">
                <Image width={240} height={240} src="/european-logo.svg" alt="European Sports Dashboard Logo" className="h-28 w-auto" />
          
              </div></Link>

              <div className="mt-5 flex-1 flex flex-col overflow-hidden min-h-0">
                <nav className="flex-1 min-h-0 overflow-y-auto px-2">
                  {userRole !== 'order_booker' && (
                    <SidebarLink href="/dashboard" className="text-base py-3 border-b border-gray-200">
                      Dashboard
                    </SidebarLink>
                  )}
                  {userRole === 'admin' && (
                    <SidebarLink href="/administration" className="text-base py-3 border-b border-gray-200">
                      Administration
                    </SidebarLink>
                  )}
                  {userRole !== 'order_booker' && userRole !== 'sales' && (
                    <SidebarLink href="/products" className="text-base py-3 border-b border-gray-200">
                      Products
                    </SidebarLink>
                  )}
                  {userRole !== 'production' && (
                  <SidebarLink href="/customers" className="text-base py-3 border-b border-gray-200">
                    Customers
                  </SidebarLink>
                  )}
                  {userRole === 'admin' && (
                  <SidebarLink href="/vendors" className="text-base py-3 border-b border-gray-200">
                    Vendors
                  </SidebarLink>
                  )}
                  {userRole === 'admin' && (
                  <SidebarLink href="/salesman" className="text-base py-3 border-b border-gray-200">
                    Salesman
                  </SidebarLink>
                  )}
                  {(userRole === 'admin' || userRole === 'employee' || userRole === 'production') && (
                  <SidebarLink href="/stock" className="text-base py-3 border-b border-gray-200">
                    Stock
                  </SidebarLink>
                   )}
                  {(userRole === 'admin' || userRole === 'production') && (
                  <SidebarLink href="/shop-order-approval" className="text-base py-3 border-b border-gray-200">
                    <span className="flex items-center">
                      Shop Order Approval
                      <ShopOrderApprovalBadge />
                    </span>
                  </SidebarLink>
                   )}
                  {(userRole === 'admin' || userRole === 'employee' || userRole === 'cashier' || userRole === 'sales') && (
                  <SidebarLink href="/demand" className="text-base py-3 border-b border-gray-200">
                    Demand
                  </SidebarLink>
                   )}
                  {(userRole === 'admin' || userRole === 'employee' || userRole === 'cashier') && (
                  <SidebarLink href="/tournaments" className="text-base py-3 border-b border-gray-200">
                    Tournaments
                  </SidebarLink>
                   )}
                  {userRole !== 'order_booker' && userRole !== 'production' && (
                    <SidebarLink href="/expenses" className="text-base py-3 border-b border-gray-200">
                      Expenses
                    </SidebarLink>
                  )}
                  {(userRole === 'admin' || userRole === 'cashier' || userRole === 'sales') && (
                    <SidebarLink href="/cash-deposits" className="text-base py-3 border-b border-gray-200">
                      <span className="flex items-center">
                        Payments Record
                        <CashDepositBadge role={userRole} />
                      </span>
                    </SidebarLink>
                  )}
                  {userRole !== 'production' && userRole !== 'sales' && (
                  <SidebarLink href="/customer-invoice" className="text-base py-3 border-b border-gray-200" target="_blank" rel="noopener noreferrer">
                    Customer Invoice
                  </SidebarLink>
                  )}
                  {(userRole === 'admin' || userRole === 'employee') && (
                    <SidebarLink href="/customer-category" className="text-base py-3 border-b border-gray-200">
                      Customer Category
                    </SidebarLink>
                  )}

                  <SidebarLink href="/view-customer-order" className="text-base py-3 border-b border-gray-200">
                    View Customer Order
                  </SidebarLink>

                  {userRole !== 'order_booker' && userRole !== 'production' && userRole !== 'sales' && (
                    <SidebarLink href="/walkin-invoice" className="text-base py-3 border-b border-gray-200" target="_blank" rel="noopener noreferrer">
                      Walk-in Invoice
                    </SidebarLink>
                  )}

                  {(userRole === 'admin' || userRole === 'employee' || userRole === 'production' || userRole === 'sales') && (
                    <SidebarLink href="/sales-view" className="text-base py-3 border-b border-gray-200">
                      Sales View
                    </SidebarLink>
                  )}
                  <SidebarLink href="/duplicate-bill" className="text-base py-3 border-b border-gray-200">
                    Duplicate Bill
                  </SidebarLink>
                  {userRole !== 'order_booker' && userRole !== 'production' && userRole !== 'sales' && (
                    <SidebarLink href="/refund" className="text-base py-3 border-b border-gray-200">
                      Refund
                    </SidebarLink>
                  )}
                  {(userRole === 'admin' || userRole === 'cashier' || userRole === 'production') && (
                    <SidebarLink href="/quotation" className="text-base py-3 border-b border-gray-200" target="_blank" rel="noopener noreferrer">
                      Quotation
                    </SidebarLink>
                  )}
                  <SidebarLink href="/logout" className="text-base py-3">
                    Logout
                  </SidebarLink>
                </nav>
              </div>
            </div>
          </div>

          {/* Main content */}
          <div 
            id="main-content" 
            className={`flex flex-col flex-1 transition-all duration-300 ease-in-out bg-white overflow-hidden ${
              sidebarOpen ? 'md:ml-64' : 'ml-0'
            }`}
          >
            <header className="bg-white shadow-sm sticky top-0 z-20 flex items-center justify-end px-4 py-2">
              <BranchSwitcher userRole={userRole} />
              {userRole === 'cashier' && (
                <SalesmanAttendanceWidget />
              )}
            </header>
            <main className="flex-1 md:px-6 md:pb-6 md:pt-2 bg-white">
              {children}
            </main>
            <WhatsAppButton />
          </div>
        </div>
      </ToastProvider>
  );
}

export default function PagesLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <SidebarLayoutContent>{children}</SidebarLayoutContent>
    </SidebarProvider>
  );
}
