'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import Link from 'next/link';
import PageHeader from '@/components/ui/PageHeader';
import ReportModal from '@/components/ui/ReportModal';
import DemandTrendPanel, { type DemandStatsResponse } from '@/components/demand/DemandTrendPanel';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

interface UpcomingTournament {
  id: string;
  name: string;
  sport: 'CRICKET' | 'FOOTBALL' | 'TENNIS';
  start_date: string;
  end_date: string | null;
}

const sportMeta: Record<string, { icon: string; label: string; hint: string; badge: string }> = {
  CRICKET: { icon: '🏏', label: 'Cricket', hint: 'Cricket Jerseys, Kit', badge: 'bg-lime-100 text-lime-800' },
  FOOTBALL: { icon: '⚽', label: 'Football', hint: 'Football Jersey, Shorts', badge: 'bg-blue-100 text-blue-800' },
  TENNIS: { icon: '🎾', label: 'Tennis', hint: 'Tennis Accessories', badge: 'bg-purple-100 text-purple-800' },
};

// Parse "YYYY-MM-DD" as a local calendar date. new Date("YYYY-MM-DD") parses as UTC midnight,
// which shows the previous day in timezones behind UTC.
const parseLocalDate = (value: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
};

// Today's date as "YYYY-MM-DD" in local time (toISOString() gives the UTC date).
const localTodayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const formatShortDate = (value: string) =>
  parseLocalDate(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

const daysUntilLabel = (dateStr: string) => {
  const start = parseLocalDate(dateStr);
  const today = new Date();
  start.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  const days = Math.round((start.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (days > 1) return `In ${days} days`;
  if (days === 1) return 'Tomorrow';
  if (days === 0) return 'Today';
  return 'Underway';
};

interface DashboardData {
  totalSales: number;
  totalExpense: number;
  monthlyExpense?: number; // Admin only: rent, salary... (not in totalExpense / the chart)
  totalPurchase: number;
  outOfStock: number;
  shortStock: number;
  adminUser: string;
  userRole: string;
  openingBalance: number;
  chartData?: {
    dates: string[];
    sales: number[];
    expenses: number[];
  };
  month?: number;
  year?: number;
  monthName?: string;
  dateRange?: {
    from: string;
    to: string;
  };
}

const DashboardPage: React.FC = () => {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [chartLoading, setChartLoading] = useState(false);
  const [userRole, setUserRole] = useState<string>('Admin');
  const [pendingDeposits, setPendingDeposits] = useState(0);
  // Oldest few pending deposits (deposit no + Cash Of) shown in the banner
  const [pendingDepositItems, setPendingDepositItems] = useState<{ deposit_no: string; cash_from: string; cash_to: string }[]>([]);
  // Online payments (Easypaisa / bank) waiting for a screenshot check, oldest first
  const [pendingProofs, setPendingProofs] = useState(0);
  const [missingProofs, setMissingProofs] = useState(0);
  const [pendingProofItems, setPendingProofItems] = useState<{ invoice_no: string; customer_name: string | null; amount: number; payment_method: string }[]>([]);
  const isCashierLike = userRole === 'Cashier' || userRole === 'Order Booker' || userRole === 'Production' || userRole === 'Sales';
  // Top Demand panel: Admin/Employee + Sales (Sales still gets no sales chart)
  const showDemandPanel = !isCashierLike || userRole === 'Sales';
  const [showShopReportModal, setShowShopReportModal] = useState(false);
  const [upcomingTournaments, setUpcomingTournaments] = useState<UpcomingTournament[]>([]);
  const [tournamentsLoading, setTournamentsLoading] = useState(true);

  const [demandStats, setDemandStats] = useState<DemandStatsResponse | null>(null);
  const [demandStatsLoading, setDemandStatsLoading] = useState(false);

  // Single Date Range for both KPI cards and Chart - defaults to TODAY (daily view)
  const todayStr = localTodayStr();
  const [fromDate, setFromDate] = useState<string>(todayStr);
  const [toDate, setToDate] = useState<string>(todayStr);

  const [dashboardData, setDashboardData] = useState<DashboardData>({
    totalSales: 0,
    totalExpense: 0,
    totalPurchase: 0,
    outOfStock: 0,
    shortStock: 0,
    adminUser: 'Admin',
    userRole: 'Admin',
    openingBalance: 0,
    chartData: {
      dates: [],
      sales: [],
      expenses: [],
    },
    dateRange: {
      from: localTodayStr(),
      to: localTodayStr(),
    },
  });

  const fetchUpcomingTournaments = async () => {
    try {
      const response = await fetch('/api/tournament/upcoming?days_ahead=90', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (response.ok) {
        const data = await response.json();
        setUpcomingTournaments(data.data || []);
      }
    } catch (error) {
      console.error('Error fetching upcoming tournaments:', error);
    } finally {
      setTournamentsLoading(false);
    }
  };

  // Fetch current user role on mount
  useEffect(() => {
    const fetchUserRole = async () => {
      try {
        const response = await fetch('/api/auth/session', {
          credentials: 'include',
        });
        if (response.ok) {
          const data = await response.json();
          if (data.user?.role) {
            const role = data.user.role;
            const roleDisplayMap: Record<string, string> = {
              'order_booker': 'Order Booker',
            };
            const capitalizedRole = roleDisplayMap[role] || (role.charAt(0).toUpperCase() + role.slice(1));
            setUserRole(capitalizedRole);

            const todayStr = localTodayStr();
            setFromDate(todayStr);
            setToDate(todayStr);

            // CASHIER / ORDER_BOOKER / PRODUCTION / SALES: Auto-fetch today's data only, no chart shown
            if (role === 'cashier' || role === 'order_booker' || role === 'production' || role === 'sales') {
              fetchDashboardData(todayStr, todayStr, false);
              if (role === 'sales') fetchDemandStats(todayStr, todayStr);
            } else {
              // ADMIN/EMPLOYEE: Auto-fetch TODAY's data with chart on mount
              fetchDashboardData(todayStr, todayStr, true);
              fetchDemandStats(todayStr, todayStr);
            }

            // Cash deposits waiting for approval (sales/admin review them)
            if (role === 'admin' || role === 'sales') {
              fetch('/api/cash-deposits/pending-count', { credentials: 'include' })
                .then((res) => (res.ok ? res.json() : null))
                .then((counts) => {
                  setPendingDeposits(counts?.pending || 0);
                  setPendingDepositItems(counts?.items || []);
                })
                .catch((error) => console.error('Error fetching pending deposits:', error));
              fetch('/api/payments-record/pending-count', { credentials: 'include' })
                .then((res) => (res.ok ? res.json() : null))
                .then((counts) => {
                  setPendingProofs(counts?.proofs_pending || 0);
                  setMissingProofs(counts?.proofs_missing || 0);
                  setPendingProofItems(counts?.proof_items || []);
                })
                .catch((error) => console.error('Error fetching pending pay slips:', error));
            }

            // Tournaments card is hidden for Production/Sales - skip the call
            // entirely instead of firing a request they don't have access to.
            if (role === 'production' || role === 'sales') {
              setTournamentsLoading(false);
            } else {
              fetchUpcomingTournaments();
            }
          }
        }
      } catch (error) {
        console.error('Error fetching user role:', error);
        setLoading(false);
      }
    };

    fetchUserRole();
  }, []);

  const fetchDashboardData = async (kpiFrom: string, kpiTo: string, fetchChart: boolean) => {
    try {
      setLoading(true);

      // Fetch chart data first if needed (for Admin/Employee)
      if (fetchChart && !isCashierLike) {
        setChartLoading(true);
        const chartResponse = await fetch(`/api/dashboard/stats?from_date=${kpiFrom}&to_date=${kpiTo}`, {
          credentials: 'include',
        });

        if (chartResponse.ok) {
          const chartDataResult = await chartResponse.json();
          setDashboardData(chartDataResult);
        }
        setChartLoading(false);
      } else {
        // Fetch only KPI data (for Cashier)
        const kpiResponse = await fetch(`/api/dashboard/stats?from_date=${kpiFrom}&to_date=${kpiTo}`, {
          credentials: 'include',
        });

        if (kpiResponse.ok) {
          const kpiData = await kpiResponse.json();
          setDashboardData(kpiData);
        } else {
          console.error('Failed to fetch KPI data');
        }
      }
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleFetchClick = () => {
    if (fromDate && toDate) {
      fetchDashboardData(fromDate, toDate, !isCashierLike);
      if (showDemandPanel) fetchDemandStats(fromDate, toDate);
    }
  };

  // Top-demanded-articles summary - same date range as the KPI/sales chart
  // above, Admin/Employee only (Cashier/Order Booker skip it, same gate as
  // the sales chart).
  const fetchDemandStats = async (from: string, to: string) => {
    try {
      setDemandStatsLoading(true);
      const params = new URLSearchParams({ from_date: from, to_date: to });
      const response = await fetch(`/api/demand/stats?${params.toString()}`, { credentials: 'include' });
      if (response.ok) {
        const data = await response.json();
        setDemandStats(data);
      }
    } catch (error) {
      console.error('Error fetching demand stats:', error);
    } finally {
      setDemandStatsLoading(false);
    }
  };

  const isSameMonth = fromDate && toDate &&
    parseLocalDate(fromDate).getMonth() === parseLocalDate(toDate).getMonth() &&
    parseLocalDate(fromDate).getFullYear() === parseLocalDate(toDate).getFullYear();
  const isSameYear = fromDate && toDate &&
    parseLocalDate(fromDate).getFullYear() === parseLocalDate(toDate).getFullYear();
  const monthAbbrs = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // Check if chart data exists (for Admin/Employee only)
  const hasChartData = !isCashierLike &&
                       dashboardData.chartData &&
                       dashboardData.chartData.dates &&
                       dashboardData.chartData.dates.length > 0;

  // Process chart data based on selection
  const processChartData = () => {
    if (!hasChartData) return null;
    
    // SAME MONTH: Show daily data (1-March, 2-March... 31-March)
    if (isSameMonth) {
      return {
        labels: dashboardData.chartData!.dates.map(dateStr => {
          const date = parseLocalDate(dateStr);
          return `${date.getDate()}-${monthAbbrs[date.getMonth()]}`;
        }),
        datasets: [
          {
            label: 'Sales',
            data: dashboardData.chartData!.sales,
            borderColor: 'rgb(75, 192, 192)',
            backgroundColor: 'rgba(75, 192, 192, 0.2)',
            fill: true,
            tension: 0,
          },
          {
            label: 'Expenses',
            data: dashboardData.chartData!.expenses,
            borderColor: 'rgb(255, 99, 132)',
            backgroundColor: 'rgba(255, 99, 132, 0.2)',
            fill: true,
            tension: 0,
          },
        ],
      };
    }
    
    // DIFFERENT MONTHS, SAME YEAR: Show weekly data with date ranges (Jan 1-7, Jan 8-14...)
    if (isSameYear) {
      const weeks: { [key: string]: { sales: number; expenses: number; startDate: Date; endDate: Date } } = {};
      const labels: string[] = [];

      // Pre-calculate week ranges for each month in the data
      const monthWeekRanges: { [key: string]: [number, number][] } = {};

      dashboardData.chartData!.dates.forEach((dateStr) => {
        const date = parseLocalDate(dateStr);
        const monthKey = `${date.getFullYear()}-${date.getMonth()}`;
        const monthLastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();

        if (!monthWeekRanges[monthKey]) {
          // Calculate 4 weeks for each month: [1-7], [8-14], [15-21], [22-lastDay]
          monthWeekRanges[monthKey] = [
            [1, 7],
            [8, 14],
            [15, 21],
            [22, monthLastDay]
          ];
        }
      });

      dashboardData.chartData!.dates.forEach((dateStr, index) => {
        const date = parseLocalDate(dateStr);
        const monthAbbr = monthAbbrs[date.getMonth()];
        const dayOfMonth = date.getDate();
        const monthKey = `${date.getFullYear()}-${date.getMonth()}`;

        // Determine which week this date belongs to
        let weekIndex = 3; // Default to last week (22-lastDay)
        if (dayOfMonth <= 7) weekIndex = 0;
        else if (dayOfMonth <= 14) weekIndex = 1;
        else if (dayOfMonth <= 21) weekIndex = 2;

        const weekRange = monthWeekRanges[monthKey][weekIndex];
        const weekStart = weekRange[0];
        const weekEnd = weekRange[1];
        const weekKey = `${monthAbbr} ${weekStart}-${weekEnd}`;

        if (!weeks[weekKey]) {
          weeks[weekKey] = {
            sales: 0,
            expenses: 0,
            startDate: new Date(date.getFullYear(), date.getMonth(), weekStart),
            endDate: new Date(date.getFullYear(), date.getMonth(), weekEnd)
          };
          labels.push(weekKey);
        }

        weeks[weekKey].sales += dashboardData.chartData!.sales[index];
        weeks[weekKey].expenses += dashboardData.chartData!.expenses[index];
      });

      return {
        labels,
        datasets: [
          {
            label: 'Sales',
            data: labels.map(label => weeks[label].sales),
            borderColor: 'rgb(75, 192, 192)',
            backgroundColor: 'rgba(75, 192, 192, 0.2)',
            fill: true,
            tension: 0,
          },
          {
            label: 'Expenses',
            data: labels.map(label => weeks[label].expenses),
            borderColor: 'rgb(255, 99, 132)',
            backgroundColor: 'rgba(255, 99, 132, 0.2)',
            fill: true,
            tension: 0,
          },
        ],
      };
    }
    
    // DIFFERENT YEARS: Show monthly data (Jan, Feb, Mar... Dec)
    const months: { [key: string]: { sales: number; expenses: number } } = {};
    const labels: string[] = [];
    
    dashboardData.chartData!.dates.forEach((dateStr, index) => {
      const date = parseLocalDate(dateStr);
      const monthKey = monthAbbrs[date.getMonth()];
      
      if (!months[monthKey]) {
        months[monthKey] = { sales: 0, expenses: 0 };
        labels.push(monthKey);
      }
      
      months[monthKey].sales += dashboardData.chartData!.sales[index];
      months[monthKey].expenses += dashboardData.chartData!.expenses[index];
    });
    
    return {
      labels,
      datasets: [
        {
          label: 'Sales',
          data: labels.map(label => months[label]?.sales || 0),
          borderColor: 'rgb(75, 192, 192)',
          backgroundColor: 'rgba(75, 192, 192, 0.2)',
          fill: true,
          tension: 0,
        },
        {
          label: 'Expenses',
          data: labels.map(label => months[label]?.expenses || 0),
          borderColor: 'rgb(255, 99, 132)',
          backgroundColor: 'rgba(255, 99, 132, 0.2)',
          fill: true,
          tension: 0,
        },
      ],
    };
  };

  const chartData = processChartData();

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top' as const,
      },
      tooltip: {
        mode: 'index' as const,
        intersect: false,
        callbacks: {
          label: function (context: any) {
            return `${context.dataset.label}: Rs. ${context.parsed.y.toLocaleString()}`;
          },
        },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: {
          callback: function (value: any) {
            return 'Rs. ' + value.toLocaleString();
          },
        },
      },
      x: {
        ticks: {
          maxRotation: 45,
          minRotation: 45,
          autoSkip: false,
        },
      },
    },
  };

  if (loading) {
    return (
      <div className="p-2 py-5">
        <PageHeader title="Dashboard" />

        {/* Main Content - 85% width, centered */}
        <div className="max-w-[100%] md:max-w-[85%] mx-auto">
          {/* NO Date Range Picker during loading - prevents UX flicker for Cashier */}

          {/* Loading Skeleton for KPI Cards - Row 1 (4 cards) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6 mb-4 md:mb-6">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="regal-card p-3 md:p-4" style={{ minHeight: '80px' }}>
                <div className="animate-pulse flex items-center justify-between h-full">
                  <div className="flex-1">
                    <div className="h-3 md:h-4 bg-gray-200 rounded w-20 md:w-24 mb-2"></div>
                    <div className="h-6 md:h-8 bg-gray-200 rounded w-24 md:w-32 mb-2"></div>
                  </div>
                  <div className="h-8 md:h-10 w-8 md:w-10 bg-gray-200 rounded"></div>
                </div>
              </div>
            ))}
          </div>

          {/* Loading Skeleton for KPI Cards - Row 2 (3 cards) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 mb-4 md:mb-6">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="regal-card p-3 md:p-4" style={{ minHeight: '80px' }}>
                <div className="animate-pulse flex items-center justify-between h-full">
                  <div className="flex-1">
                    <div className="h-3 md:h-4 bg-gray-200 rounded w-20 md:w-24 mb-2"></div>
                    <div className="h-6 md:h-8 bg-gray-200 rounded w-24 md:w-32 mb-2"></div>
                  </div>
                  <div className="h-8 md:h-10 w-8 md:w-10 bg-gray-200 rounded"></div>
                </div>
              </div>
            ))}
          </div>

          {/* NO Chart Skeleton for Cashier - prevents UX flicker */}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4">
      <PageHeader title="Dashboard" />

      {/* Main Content - Wider on mobile */}
      <div className="max-w-[100%] md:max-w-[85%] mx-auto">
        {/* Date Range Picker - Hide for Cashier/Order Booker */}
        {!isCashierLike && (
          <div className="mb-4 md:mb-6 bg-white p-3 md:p-4">
            {/* Mobile: dates side by side, fetch button below */}
            <div className="md:hidden">
              <div className="flex gap-2 mb-3">
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-medium text-gray-600 mb-1">From Date</label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="regal-input text-sm w-full"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-medium text-gray-600 mb-1">To Date</label>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="regal-input text-sm w-full"
                  />
                </div>
              </div>
              <button
                onClick={handleFetchClick}
                disabled={loading || !fromDate || !toDate}
                className="bg-regal-yellow text-regal-black px-4 py-4 rounded-md text-sm font-semibold hover:bg-yellow-400 transition disabled:opacity-50 disabled:cursor-not-allowed w-full"
              >
                {loading ? 'Fetching...' : 'Fetch'}
              </button>
            </div>

            {/* Desktop: original layout - all in one row */}
            <div className="hidden md:flex md:flex-col md:items-end">
              <div className="flex flex-col sm:flex-row items-start sm:items-end gap-3 w-full md:w-auto">
                <div className="w-full sm:w-auto">
                  <label className="block text-xs font-medium text-gray-600 mb-1">From Date</label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="regal-input text-sm w-full"
                  />
                </div>
                <div className="w-full sm:w-auto">
                  <label className="block text-xs font-medium text-gray-600 mb-1">To Date</label>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="regal-input text-sm w-full"
                  />
                </div>
                <button
                  onClick={handleFetchClick}
                  disabled={loading || !fromDate || !toDate}
                  className="bg-regal-yellow text-regal-black px-4 py-2 rounded-md text-sm font-semibold hover:bg-yellow-400 transition disabled:opacity-50 disabled:cursor-not-allowed w-full sm:w-auto"
                >
                  {loading ? 'Fetching...' : 'Fetch'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Cash deposits waiting for approval - sales/admin only */}
        {pendingDeposits > 0 && (
          <div className="regal-card p-3 md:p-4 mb-4 md:mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-l-4 border-regal-yellow">
            <div className="flex items-center gap-3">
              <div className="text-3xl">🏦</div>
              <div>
                <p className="text-base md:text-lg font-semibold text-gray-900">
                  {pendingDeposits} cash deposit{pendingDeposits === 1 ? '' : 's'} pending
                </p>
                {pendingDepositItems.map((d) => {
                  const fmt = (v: string) => new Date(v).toLocaleDateString('en-GB');
                  const cashOf = d.cash_from === d.cash_to ? fmt(d.cash_from) : `${fmt(d.cash_from)} – ${fmt(d.cash_to)}`;
                  return (
                    <p key={d.deposit_no} className="text-xs md:text-sm text-gray-700">
                      <span className="font-medium">{d.deposit_no}</span> · Cash of {cashOf}
                    </p>
                  );
                })}
                {pendingDeposits > pendingDepositItems.length && pendingDepositItems.length > 0 && (
                  <p className="text-xs text-gray-500">+{pendingDeposits - pendingDepositItems.length} more</p>
                )}
                <p className="text-xs md:text-sm text-gray-600">Check the bank slips and approve or reject.</p>
              </div>
            </div>
            <Link href="/cash-deposits" className="regal-btn bg-regal-yellow text-regal-black text-center whitespace-nowrap">
              Review
            </Link>
          </div>
        )}

        {/* Online payments waiting for a screenshot check - sales/admin only */}
        {(pendingProofs > 0 || missingProofs > 0) && (
          <div className="regal-card p-3 md:p-4 mb-4 md:mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-l-4 border-regal-yellow">
            <div className="flex items-center gap-3">
              <div className="text-3xl">📱</div>
              <div>
                {pendingProofs > 0 && (
                  <p className="text-base md:text-lg font-semibold text-gray-900">
                    {pendingProofs} online payment{pendingProofs === 1 ? '' : 's'} pending verification
                  </p>
                )}
                {pendingProofItems.map((p, i) => (
                  <p key={`${p.invoice_no}-${i}`} className="text-xs md:text-sm text-gray-700">
                    <span className="font-medium">{p.invoice_no}</span>
                    {p.customer_name ? ` · ${p.customer_name}` : ''} · Rs. {p.amount.toLocaleString('en-PK')} ·{' '}
                    <span className="capitalize">{p.payment_method}</span>
                  </p>
                ))}
                {pendingProofs > pendingProofItems.length && pendingProofItems.length > 0 && (
                  <p className="text-xs text-gray-500">+{pendingProofs - pendingProofItems.length} more</p>
                )}
                {missingProofs > 0 && (
                  <p className="text-xs md:text-sm text-orange-700">
                    {missingProofs} online payment{missingProofs === 1 ? '' : 's'} without pay slip
                  </p>
                )}
                <p className="text-xs md:text-sm text-gray-600">Verify each pay slip against the account and approve or reject.</p>
              </div>
            </div>
            <Link href="/cash-deposits" className="regal-btn bg-regal-yellow text-regal-black text-center whitespace-nowrap">
              Review
            </Link>
          </div>
        )}

        {/* Top Row - 4 KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6 mb-4 md:mb-6">
          {/* Sale */}
          <div className="regal-card p-3 md:p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs md:text-sm font-medium text-gray-600 mb-1">Sale</p>
                <p className="text-xl md:text-2xl font-semibold text-gray-900">
                  Rs. {Math.round(dashboardData.totalSales).toLocaleString()}
                </p>
              </div>
              <div className="text-3xl md:text-4xl">💰</div>
            </div>
          </div>

          {/* Expense */}
          <div className="regal-card p-3 md:p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs md:text-sm font-medium text-gray-600 mb-1">Expense</p>
                <p className="text-xl md:text-2xl font-semibold text-gray-900">
                  Rs. {Math.round(dashboardData.totalExpense).toLocaleString()}
                </p>
                {dashboardData.monthlyExpense !== undefined && (
                  <p className="text-[10px] md:text-xs font-medium text-gray-600">
                    Monthly: Rs. {Math.round(dashboardData.monthlyExpense).toLocaleString()}
                  </p>
                )}
              </div>
              <div className="text-3xl md:text-4xl">💸</div>
            </div>
          </div>

          {/* Purchase */}
          <div className="regal-card p-3 md:p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs md:text-sm font-medium text-gray-600 mb-1">Purchase</p>
                <p className="text-xl md:text-2xl font-semibold text-gray-900">
                  Rs. {Math.round(dashboardData.totalPurchase).toLocaleString()}
                </p>
              </div>
              <div className="text-3xl md:text-4xl">🛒</div>
            </div>
          </div>

          {/* Out Of Stock - Sales doesn't have Stock/Shop Order access, so keep this card informational-only for them */}
          <div
            className={`regal-card p-3 md:p-4 transition-shadow ${userRole !== 'Sales' ? 'cursor-pointer hover:shadow-md' : ''}`}
            onClick={() => { if (userRole !== 'Sales') router.push('/stock-order?filter=zero'); }}
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs md:text-sm font-medium text-gray-600 mb-1">Out Of Stock</p>
                <p className="text-xl md:text-2xl font-semibold text-gray-900">
                  {dashboardData.outOfStock}
                </p>
                <p className="text-[10px] md:text-xs font-medium text-gray-600 mb-1">Products with zero inventory.</p>
              </div>
              <div className="text-3xl md:text-4xl">📦</div>
            </div>
          </div>
        </div>

        {/* Middle Row - 3 Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 mb-4 md:mb-6">
          {/* Short Stock - Sales doesn't have Stock/Shop Order access, so keep this card informational-only for them */}
          <div
            className={`regal-card p-3 md:p-4 transition-shadow ${userRole !== 'Sales' ? 'cursor-pointer hover:shadow-md' : ''}`}
            onClick={() => { if (userRole !== 'Sales') router.push('/stock-order?filter=short'); }}
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs md:text-sm font-medium text-gray-600 mb-1">Short Stock</p>
                <p className="text-xl md:text-2xl font-semibold text-gray-900">
                  {dashboardData.shortStock}
                </p>
                <p className="text-[10px] md:text-xs font-medium text-gray-600 mb-1">Products with low inventory.</p>
              </div>
              <div className="text-3xl md:text-4xl">⚠️</div>
            </div>
          </div>

          {/* User */}
          <div className="regal-card p-3 md:p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs md:text-sm font-medium text-gray-600 mb-1">User</p>
                <p className="text-lg md:text-xl font-semibold text-gray-900">
                  {dashboardData.adminUser}
                </p>
                <p className="text-xs text-gray-500 mt-1">
                  {dashboardData.userRole === 'order_booker' ? 'Order Booker' : dashboardData.userRole}
                </p>
              </div>
              <div className="text-3xl md:text-4xl">👤</div>
            </div>
          </div>

          {/* Opening Balance */}
          <div className="regal-card p-3 md:p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs md:text-sm font-medium text-gray-600 mb-1">Opening</p>
                <p className="text-xl md:text-2xl font-semibold text-gray-900">
                  Rs. {Math.round(dashboardData.openingBalance).toLocaleString()}
                </p>
              </div>
              <div className="text-3xl md:text-4xl">💵</div>
            </div>
          </div>
        </div>

        {/* Quick Actions - Admin, Employee, and Production */}
        {(userRole === 'Admin' || userRole === 'Employee' || userRole === 'Production') && (
          <div className="grid grid-cols-1 gap-4 md:gap-6 mb-4 md:mb-6">
            <div className="regal-card p-3 md:p-4">
              <p className="text-xs md:text-sm font-medium text-gray-600 mb-3">Quick Actions</p>
              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  onClick={() => setShowShopReportModal(true)}
                  className="regal-btn bg-regal-yellow text-regal-black text-sm md:text-base w-full sm:w-auto py-4"
                >
                  Shop Requirement Report
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Top Demand - same date range as the KPI/sales chart above; Admin/Employee/Sales */}
        {showDemandPanel && (
          <div className="mb-4 md:mb-6">
            <DemandTrendPanel
              stats={demandStats}
              loading={demandStatsLoading}
              fromDate={fromDate}
              toDate={toDate}
              viewAllHref="/demand"
            />
          </div>
        )}

        {/* Upcoming Tournaments - auto-synced cricket/football schedule, for restock planning; not shown to Production/Sales */}
        {userRole !== 'Production' && userRole !== 'Sales' && (
        <div className="regal-card p-3 md:p-4 mb-4 md:mb-6">
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="text-sm md:text-base font-semibold text-gray-900">🏆 Upcoming Tournaments</p>
              <p className="text-xs text-gray-500">Auto-synced cricket &amp; football schedules</p>
            </div>
            <Link href="/tournaments" className="text-xs md:text-sm font-medium text-regal-black underline hover:no-underline">
              View All
            </Link>
          </div>

          {tournamentsLoading ? (
            <div className="animate-pulse space-y-2">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="h-10 bg-gray-100 rounded"></div>
              ))}
            </div>
          ) : upcomingTournaments.length === 0 ? (
            <p className="text-sm text-gray-500 py-2">
              No tournaments in the next 90 days yet. They sync automatically, or{' '}
              <Link href="/tournaments" className="underline">add one manually</Link>.
            </p>
          ) : (
            <div className="divide-y divide-gray-100">
              {upcomingTournaments.slice(0, 5).map((t) => {
                const meta = sportMeta[t.sport];
                return (
                  <div key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xl md:text-2xl">{meta.icon}</span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 break-words">{t.name}</p>
                        <p className="text-xs text-gray-500">
                          {formatShortDate(t.start_date)}
                          {t.end_date ? ` – ${formatShortDate(t.end_date)}` : ''} · {meta.hint}
                        </p>
                      </div>
                    </div>
                    <span className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-medium ${meta.badge}`}>
                      {daysUntilLabel(t.start_date)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        )}

        {/* Chart Section - Only for Admin/Employee */}
        {!isCashierLike && (
          <div className="mt-4 md:mt-8 regal-card p-3 md:p-6">
            {/* Chart Header */}
            <div className="p-1">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base md:text-lg font-semibold text-gray-700">GRAPH</h3>

                </div>
              </div>
            </div>

            {/* Chart Loading State */}
            {chartLoading ? (
              <div className="h-64 md:h-96 flex items-center justify-center">
                <div className="animate-pulse flex flex-col items-center">
                  <div className="h-8 w-8 border-4 border-regal-yellow border-t-transparent rounded-full animate-spin mb-4"></div>
                  <p className="text-gray-500 text-sm">Loading chart data...</p>
                </div>
              </div>
            ) : hasChartData ? (
              <>
                {/* Chart */}
                <div className="h-64 md:h-96">
                  <Line data={chartData!} options={chartOptions} />
                </div>
                <p className="text-xs md:text-sm text-gray-500 mt-4 text-center">
                  {isSameMonth
                    ? `Daily trend from ${fromDate} to ${toDate}`
                    : isSameYear
                    ? `Weekly trend from ${fromDate} to ${toDate}`
                    : `Monthly trend from ${fromDate} to ${toDate}`
                  }
                </p>
              </>
            ) : (
              <div className="h-64 md:h-96 flex items-center justify-center">
                <p className="text-gray-500 text-sm">No data available for selected period</p>
              </div>
            )}
          </div>
        )}

        {/* Cashier Info - Only for Cashier */}
        
      </div>

      <ReportModal
        isOpen={showShopReportModal}
        onClose={() => setShowShopReportModal(false)}
        title="Shop Requirement Report"
        reportUrl="/api/warehouse-stock/shop-requirement-report"
      />
    </div>
  );
};

export default DashboardPage;