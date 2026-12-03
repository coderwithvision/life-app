import React, { useState, useMemo } from 'react';
import { 
  CreditCard, 
  TrendingUp, 
  Coins, 
  Calendar, 
  Percent, 
  ArrowUpRight, 
  ArrowDownRight, 
  Download, 
  Info, 
  PieChart as PieChartIcon, 
  Table as TableIcon, 
  RefreshCw,
  Calculator,
  ShieldCheck,
  ChevronRight
} from 'lucide-react';
import { format, addMonths, addQuarters, addYears } from 'date-fns';
import { saveFile } from '../lib/saveFile';
import { useCurrencySymbol } from '../lib/currency';

type TabMode = 'loan' | 'swp';

export const CreditValueTabComponent: React.FC = () => {
  const sym = useCurrencySymbol();
  const [activeMode, setActiveMode] = useState<TabMode>('loan');

  // Mode 1: Loan Amortization Inputs
  const [loanPrincipal, setLoanPrincipal] = useState<number>(500000);
  const [loanInterestRate, setLoanInterestRate] = useState<number>(9.5); // % p.a.
  const [loanTenureValue, setLoanTenureValue] = useState<number>(5);
  const [loanTenureUnit, setLoanTenureUnit] = useState<'years' | 'months'>('years');
  const [loanFrequency, setLoanFrequency] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [loanStartDate, setLoanStartDate] = useState<string>(() => format(new Date(), 'yyyy-MM-dd'));

  // Mode 2: SWP Investment Inputs
  const [swpInitialCorpus, setSwpInitialCorpus] = useState<number>(1000000);
  const [swpGrowthRate, setSwpGrowthRate] = useState<number>(12.0); // % p.a.
  const [swpWithdrawalAmount, setSwpWithdrawalAmount] = useState<number>(8000); // per period
  const [swpTenureValue, setSwpTenureValue] = useState<number>(10);
  const [swpTenureUnit, setSwpTenureUnit] = useState<'years' | 'months'>('years');
  const [swpFrequency, setSwpFrequency] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [swpStartDate, setSwpStartDate] = useState<string>(() => format(new Date(), 'yyyy-MM-dd'));

  // Frequency multipliers
  const freqMap = {
    monthly: 12,
    quarterly: 4,
    yearly: 1
  };

  // --- LOAN AMORTIZATION CALCULATIONS ---
  const loanSchedule = useMemo(() => {
    const periodsPerYear = freqMap[loanFrequency];
    const totalPeriods = loanTenureUnit === 'years' ? loanTenureValue * periodsPerYear : Math.ceil(loanTenureValue * (periodsPerYear / 12));
    
    if (totalPeriods <= 0 || loanPrincipal <= 0) return { rows: [], emi: 0, totalInterest: 0, totalPayment: 0 };

    const r = (loanInterestRate / 100) / periodsPerYear;
    
    let emi = 0;
    if (r > 0) {
      emi = (loanPrincipal * r * Math.pow(1 + r, totalPeriods)) / (Math.pow(1 + r, totalPeriods) - 1);
    } else {
      emi = loanPrincipal / totalPeriods;
    }

    const rows: {
      period: number;
      date: string;
      payment: number;
      principalPaid: number;
      interestPaid: number;
      balancePrincipal: number;
    }[] = [];

    let currentBalance = loanPrincipal;
    let cumInterest = 0;
    let startDateObj = new Date(loanStartDate);
    if (isNaN(startDateObj.getTime())) startDateObj = new Date();

    for (let i = 1; i <= totalPeriods; i++) {
      const interestForPeriod = currentBalance * r;
      const principalForPeriod = Math.min(currentBalance, emi - interestForPeriod);
      currentBalance = Math.max(0, currentBalance - principalForPeriod);
      cumInterest += interestForPeriod;

      let rowDate = new Date(startDateObj);
      if (loanFrequency === 'monthly') rowDate = addMonths(startDateObj, i - 1);
      else if (loanFrequency === 'quarterly') rowDate = addQuarters(startDateObj, i - 1);
      else rowDate = addYears(startDateObj, i - 1);

      rows.push({
        period: i,
        date: format(rowDate, 'dd MMM yyyy'),
        payment: emi,
        principalPaid: principalForPeriod,
        interestPaid: interestForPeriod,
        balancePrincipal: currentBalance
      });

      if (currentBalance <= 0) break;
    }

    const totalPayment = emi * rows.length;

    return {
      rows,
      emi,
      totalInterest: cumInterest,
      totalPayment
    };
  }, [loanPrincipal, loanInterestRate, loanTenureValue, loanTenureUnit, loanFrequency, loanStartDate]);

  // --- SWP INVESTMENT CALCULATIONS (CORRECTED GRADUAL PROFIT ACCRUAL) ---
  const swpSchedule = useMemo(() => {
    const periodsPerYear = freqMap[swpFrequency];
    const totalPeriods = swpTenureUnit === 'years' ? swpTenureValue * periodsPerYear : Math.ceil(swpTenureValue * (periodsPerYear / 12));

    if (totalPeriods <= 0 || swpInitialCorpus <= 0) {
      return { rows: [], totalWithdrawn: 0, totalPrincipalWithdrawn: 0, totalProfitWithdrawn: 0, finalCorpus: 0 };
    }

    const r = (swpGrowthRate / 100) / periodsPerYear;

    let principalCorpus = swpInitialCorpus;
    let growthCorpus = 0;

    let cumPrincipalWithdrawn = 0;
    let cumProfitWithdrawn = 0;

    let startDateObj = new Date(swpStartDate);
    if (isNaN(startDateObj.getTime())) startDateObj = new Date();

    const rows: {
      period: number;
      date: string;
      swpAmount: number;
      principalWithdrawn: number;
      profitWithdrawn: number;
      balancePrincipal: number;
      accruedProfit: number;
      totalRemainingCorpus: number;
      cumPrincipalWithdrawn: number;
      cumProfitWithdrawn: number;
    }[] = [];

    for (let i = 1; i <= totalPeriods; i++) {
      // 1. Growth is accrued ONLY after period 1 (0 days of growth for installment 1)
      if (i > 1) {
        const currentTotalCorpus = principalCorpus + growthCorpus;
        const growthGenerated = currentTotalCorpus * r;
        growthCorpus += growthGenerated;
      }

      // 2. Withdrawal logic
      const actualWithdrawal = Math.min(swpWithdrawalAmount, principalCorpus + growthCorpus);

      // Profit component is drawn from available growth corpus (Starts at 0 for period 1)
      const profitWithdrawn = Math.min(actualWithdrawal, growthCorpus);
      const principalWithdrawn = actualWithdrawal - profitWithdrawn;

      growthCorpus -= profitWithdrawn;
      principalCorpus = Math.max(0, principalCorpus - principalWithdrawn);

      cumPrincipalWithdrawn += principalWithdrawn;
      cumProfitWithdrawn += profitWithdrawn;

      let rowDate = new Date(startDateObj);
      if (swpFrequency === 'monthly') rowDate = addMonths(startDateObj, i - 1);
      else if (swpFrequency === 'quarterly') rowDate = addQuarters(startDateObj, i - 1);
      else rowDate = addYears(startDateObj, i - 1);

      rows.push({
        period: i,
        date: format(rowDate, 'dd MMM yyyy'),
        swpAmount: actualWithdrawal,
        principalWithdrawn,
        profitWithdrawn,
        balancePrincipal: principalCorpus,
        accruedProfit: growthCorpus,
        totalRemainingCorpus: principalCorpus + growthCorpus,
        cumPrincipalWithdrawn,
        cumProfitWithdrawn
      });

      if (principalCorpus + growthCorpus <= 0) break;
    }

    return {
      rows,
      totalWithdrawn: cumPrincipalWithdrawn + cumProfitWithdrawn,
      totalPrincipalWithdrawn: cumPrincipalWithdrawn,
      totalProfitWithdrawn: cumProfitWithdrawn,
      finalCorpus: principalCorpus + growthCorpus
    };
  }, [swpInitialCorpus, swpGrowthRate, swpWithdrawalAmount, swpTenureValue, swpTenureUnit, swpFrequency, swpStartDate]);

  // CSV Export
  const handleExportCSV = () => {
    let csvContent = '';
    if (activeMode === 'loan') {
      csvContent = 'Period,Date,EMI Payment,Principal Paid,Interest Paid,Remaining Principal\n';
      loanSchedule.rows.forEach(r => {
        csvContent += `${r.period},"${r.date}",${r.payment.toFixed(2)},${r.principalPaid.toFixed(2)},${r.interestPaid.toFixed(2)},${r.balancePrincipal.toFixed(2)}\n`;
      });
    } else {
      csvContent = 'Period,Date,SWP Withdrawal,Principal Withdrawn,Profit Withdrawn,Balance Principal,Accrued Profit,Total Remaining Corpus,Cum Principal Withdrawn,Cum Profit Withdrawn\n';
      swpSchedule.rows.forEach(r => {
        csvContent += `${r.period},"${r.date}",${r.swpAmount.toFixed(2)},${r.principalWithdrawn.toFixed(2)},${r.profitWithdrawn.toFixed(2)},${r.balancePrincipal.toFixed(2)},${r.accruedProfit.toFixed(2)},${r.totalRemainingCorpus.toFixed(2)},${r.cumPrincipalWithdrawn.toFixed(2)},${r.cumProfitWithdrawn.toFixed(2)}\n`;
      });
    }

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    void saveFile(`${activeMode === 'loan' ? 'Loan_Amortization' : 'SWP_Amortization'}_Schedule.csv`, blob, 'text/csv');
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Tab Mode Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-900/80 backdrop-blur border border-slate-800 p-5 rounded-2xl shadow-xl">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
            <Calculator className="w-6 h-6 text-emerald-400" />
            Credit Value & Investment Amortization
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Calculate exact EMI loan payment breakdowns or SWP investment growth & reverse withdrawal plans.
          </p>
        </div>

        {/* Mode Switcher Buttons */}
        <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
          <button
            onClick={() => setActiveMode('loan')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
              activeMode === 'loan'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <CreditCard className="w-4 h-4" />
            Credit / Loan EMI
          </button>
          <button
            onClick={() => setActiveMode('swp')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
              activeMode === 'swp'
                ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            SWP Investment Plan
          </button>
        </div>
      </div>

      {activeMode === 'loan' ? (
        /* MODE 1: LOAN AMORTIZATION SCHEDULE */
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Input Form Card */}
            <div className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-emerald-400" />
                Loan Parameters
              </h3>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Loan Principal Amount ({sym})
                  </label>
                  <input
                    type="number"
                    value={loanPrincipal}
                    onChange={e => setLoanPrincipal(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Interest Rate (% per annum)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={loanInterestRate}
                    onChange={e => setLoanInterestRate(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Loan Tenure
                    </label>
                    <input
                      type="number"
                      value={loanTenureValue}
                      onChange={e => setLoanTenureValue(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">Unit</label>
                    <select
                      value={loanTenureUnit}
                      onChange={e => setLoanTenureUnit(e.target.value as any)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value="years">Years</option>
                      <option value="months">Months</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Payment Frequency
                    </label>
                    <select
                      value={loanFrequency}
                      onChange={e => setLoanFrequency(e.target.value as any)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value="monthly">Monthly</option>
                      <option value="quarterly">Quarterly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={loanStartDate}
                      onChange={e => setLoanStartDate(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Overview Summary Cards */}
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">Scheduled EMI Payment</span>
                  <div className="p-2 bg-emerald-950/80 border border-emerald-800/50 rounded-xl text-emerald-400">
                    <CreditCard className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4">
                  <div className="text-2xl font-extrabold text-emerald-400 font-mono">
                    {sym}{loanSchedule.emi.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 capitalize">Per {loanFrequency} period</div>
                </div>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">Total Interest Payable</span>
                  <div className="p-2 bg-rose-950/80 border border-rose-800/50 rounded-xl text-rose-400">
                    <Percent className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4">
                  <div className="text-2xl font-extrabold text-rose-400 font-mono">
                    {sym}{loanSchedule.totalInterest.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {((loanSchedule.totalInterest / (loanPrincipal || 1)) * 100).toFixed(1)}% of Principal
                  </div>
                </div>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between sm:col-span-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">Total Loan Cost (Principal + Interest)</span>
                  <div className="p-2 bg-indigo-950/80 border border-indigo-800/50 rounded-xl text-indigo-400">
                    <Coins className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-2">
                  <div className="text-3xl font-extrabold text-white font-mono">
                    {sym}{loanSchedule.totalPayment.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-xs text-slate-400">
                    {loanSchedule.rows.length} total payments
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Amortization Table */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <TableIcon className="w-5 h-5 text-emerald-400" />
                Loan Payment Amortization Table
              </h3>
              <button
                onClick={handleExportCSV}
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-xl font-medium transition-colors flex items-center gap-2"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                Export CSV
              </button>
            </div>

            <div className="overflow-x-auto max-h-[460px] scrollbar-thin scrollbar-thumb-slate-800 border border-slate-800 rounded-xl">
              <table className="w-full text-left border-collapse min-w-[640px]">
                <thead className="bg-slate-950 sticky top-0 z-10 text-xs font-semibold text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">EMI Date</th>
                    <th className="py-3 px-4 text-right">Payment</th>
                    <th className="py-3 px-4 text-right">Principal Paid</th>
                    <th className="py-3 px-4 text-right">Interest Paid</th>
                    <th className="py-3 px-4 text-right">Remaining Principal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs font-mono text-slate-200">
                  {loanSchedule.rows.map(row => (
                    <tr key={row.period} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-2.5 px-4 text-slate-500 font-sans">{row.period}</td>
                      <td className="py-2.5 px-4 font-sans text-slate-300">{row.date}</td>
                      <td className="py-2.5 px-4 text-right text-emerald-400 font-bold">
                        {sym}{row.payment.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-indigo-300">
                        {sym}{row.principalPaid.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-rose-300">
                        {sym}{row.interestPaid.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-400">
                        {sym}{row.balancePrincipal.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-950 font-mono text-xs font-bold text-white border-t-2 border-slate-700">
                  <tr>
                    <td colSpan={2} className="py-3 px-4 text-slate-400 font-sans">
                      Cumulative Totals
                    </td>
                    <td className="py-3 px-4 text-right text-emerald-400">
                      {sym}{loanSchedule.totalPayment.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right text-indigo-300">
                      {sym}{loanPrincipal.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right text-rose-300">
                      {sym}{loanSchedule.totalInterest.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-500">{sym}0.00</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* MODE 2: SWP REVERSE EMI INVESTMENT AMORTIZATION SCHEDULE */
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Input Form Card */}
            <div className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-indigo-400" />
                SWP Investment Parameters
              </h3>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Initial Investment Corpus ({sym})
                  </label>
                  <input
                    type="number"
                    value={swpInitialCorpus}
                    onChange={e => setSwpInitialCorpus(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Expected Annual Growth Rate (% p.a.)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={swpGrowthRate}
                    onChange={e => setSwpGrowthRate(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    Fixed SWP Withdrawal Amount ({sym} per period)
                  </label>
                  <input
                    type="number"
                    value={swpWithdrawalAmount}
                    onChange={e => setSwpWithdrawalAmount(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">Tenure</label>
                    <input
                      type="number"
                      value={swpTenureValue}
                      onChange={e => setSwpTenureValue(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">Unit</label>
                    <select
                      value={swpTenureUnit}
                      onChange={e => setSwpTenureUnit(e.target.value as any)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value="years">Years</option>
                      <option value="months">Months</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Withdrawal Frequency
                    </label>
                    <select
                      value={swpFrequency}
                      onChange={e => setSwpFrequency(e.target.value as any)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value="monthly">Monthly</option>
                      <option value="quarterly">Quarterly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={swpStartDate}
                      onChange={e => setSwpStartDate(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* SWP Overview Cards */}
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">Total SWP Withdrawn</span>
                  <div className="p-2 bg-indigo-950/80 border border-indigo-800/50 rounded-xl text-indigo-400">
                    <ArrowUpRight className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4">
                  <div className="text-2xl font-extrabold text-indigo-300 font-mono">
                    {sym}{swpSchedule.totalWithdrawn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Across {swpSchedule.rows.length} withdrawal periods
                  </div>
                </div>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">Cumulative Profit Withdrawn</span>
                  <div className="p-2 bg-emerald-950/80 border border-emerald-800/50 rounded-xl text-emerald-400">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4">
                  <div className="text-2xl font-extrabold text-emerald-400 font-mono">
                    {sym}{swpSchedule.totalProfitWithdrawn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Gradual accrued profit component
                  </div>
                </div>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between sm:col-span-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">Final Remaining Invested Corpus Value</span>
                  <div className="p-2 bg-purple-950/80 border border-purple-800/50 rounded-xl text-purple-400">
                    <Coins className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-2">
                  <div className="text-3xl font-extrabold text-white font-mono">
                    {sym}{swpSchedule.finalCorpus.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-xs text-slate-400">
                    Total Value = Principal Withdrawn ({sym}{swpSchedule.totalPrincipalWithdrawn.toLocaleString(undefined, { maximumFractionDigits: 0 })}) + Balance Corpus
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* SWP Amortization Table */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <TableIcon className="w-5 h-5 text-indigo-400" />
                SWP Reverse EMI Amortization Table
              </h3>
              <button
                onClick={handleExportCSV}
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-xl font-medium transition-colors flex items-center gap-2"
              >
                <Download className="w-4 h-4 text-indigo-400" />
                Export CSV
              </button>
            </div>

            <div className="overflow-x-auto max-h-[460px] scrollbar-thin scrollbar-thumb-slate-800 border border-slate-800 rounded-xl">
              <table className="w-full text-left border-collapse min-w-[850px]">
                <thead className="bg-slate-950 sticky top-0 z-10 text-xs font-semibold text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-3">#</th>
                    <th className="py-3 px-3">SWP Date</th>
                    <th className="py-3 px-3 text-right">SWP Withdrawal</th>
                    <th className="py-3 px-3 text-right">Principal Withdrawn</th>
                    <th className="py-3 px-3 text-right">Profit Component</th>
                    <th className="py-3 px-3 text-right">Balance Principal</th>
                    <th className="py-3 px-3 text-right">Accrued Profit</th>
                    <th className="py-3 px-3 text-right">Remaining Corpus Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs font-mono text-slate-200">
                  {swpSchedule.rows.map(row => (
                    <tr key={row.period} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-2.5 px-3 text-slate-500 font-sans">{row.period}</td>
                      <td className="py-2.5 px-3 font-sans text-slate-300">{row.date}</td>
                      <td className="py-2.5 px-3 text-right text-indigo-300 font-bold">
                        {sym}{row.swpAmount.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-400">
                        {sym}{row.principalWithdrawn.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-emerald-400 font-semibold">
                        {sym}{row.profitWithdrawn.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-400">
                        {sym}{row.balancePrincipal.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-emerald-300">
                        {sym}{row.accruedProfit.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-white font-bold">
                        {sym}{row.totalRemainingCorpus.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-950 font-mono text-xs font-bold text-white border-t-2 border-slate-700">
                  <tr>
                    <td colSpan={2} className="py-3 px-3 text-slate-400 font-sans">
                      Cumulative Totals
                    </td>
                    <td className="py-3 px-3 text-right text-indigo-300">
                      {sym}{swpSchedule.totalWithdrawn.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-400">
                      {sym}{swpSchedule.totalPrincipalWithdrawn.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right text-emerald-400">
                      {sym}{swpSchedule.totalProfitWithdrawn.toFixed(2)}
                    </td>
                    <td colSpan={2} className="py-3 px-3 text-right text-slate-400 font-sans font-normal">
                      Final Corpus
                    </td>
                    <td className="py-3 px-3 text-right text-white">
                      {sym}{swpSchedule.finalCorpus.toFixed(2)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const CreditValueTab = React.memo(CreditValueTabComponent);
export default CreditValueTab;

