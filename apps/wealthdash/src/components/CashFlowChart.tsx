import { useState } from 'react';
import { useApi, formatRp } from '../hooks/useApi';
import { analyticsApi } from '../services/api';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';

const CashFlowChart = () => {
  const todayStr = new Date().toISOString().split('T')[0];
  const [range, setRange] = useState<'this_week' | 'this_month' | 'this_year' | 'last_6_months' | 'custom'>('last_6_months');
  const [dateFrom, setDateFrom] = useState(`${todayStr.slice(0, 8)}01`);
  const [dateTo, setDateTo] = useState(todayStr);
  const isCustom = range === 'custom';
  const customValid = !isCustom || (!!dateFrom && !!dateTo && dateFrom <= dateTo);

  const { data: cashflow } = useApi(
    () => customValid
      ? analyticsApi.cashflow(
          range === 'last_6_months' ? undefined : range,
          6,
          isCustom ? dateFrom : undefined,
          isCustom ? dateTo : undefined
        )
      : Promise.resolve([]),
    [range, dateFrom, dateTo, customValid]
  );

  const formatMonth = (period: string) => {
    if (!period) return '';
    const parts = period.split('-');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (parts.length === 3) {
      // YYYY-MM-DD format (daily)
      if (range === 'this_week') {
        const dateObj = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
        const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
        return days[dateObj.getDay()];
      }
      if (range === 'custom') {
        return `${parseInt(parts[2])}/${parseInt(parts[1])}`;
      }
      return parseInt(parts[2]).toString(); // Day of month
    } else {
      // YYYY-MM format (monthly)
      const [, m] = parts;
      if (range === 'custom') return `${months[parseInt(m) - 1] || m} ${parts[0].slice(2)}`;
      return months[parseInt(m) - 1] || m;
    }
  };

  const yAxisFormatter = (value: number) => {
    if (value === 0) return '0';
    if (value >= 1000000) return `${(value / 1000000).toFixed(0)}M`;
    if (value >= 1000) return `${(value / 1000).toFixed(0)}k`;
    return value.toString();
  };

  // Ensure data is sorted by period if it isn't already
  const sortedData = cashflow ? [...cashflow].sort((a, b) => a.period.localeCompare(b.period)) : [];
  
  // Map data to match exact desired format
  const chartData = sortedData.map(d => {
    const rawParts = d.period.split('-');
    let fullDateLabel = formatMonth(d.period);
    if (rawParts.length === 3) {
      const dateObj = new Date(parseInt(rawParts[0]), parseInt(rawParts[1]) - 1, parseInt(rawParts[2]));
      if (range === 'this_week') {
        const daysFull = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
        const formattedDate = dateObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
        fullDateLabel = `${daysFull[dateObj.getDay()]} (${formattedDate})`;
      } else {
        fullDateLabel = dateObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
      }
    } else {
      const [, m] = d.period.split('-');
      const monthsFull = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      fullDateLabel = `${monthsFull[parseInt(m) - 1]} ${rawParts[0]}`;
    }

    return {
      name: formatMonth(d.period),
      fullName: fullDateLabel,
      Income: d.income,
      Expenses: d.expense
    };
  });

  // Titik hanya ditampilkan pada hari/bulan yang punya transaksi agar perubahan mudah terlihat.
  const renderDot = (color: string) => (props: any) => {
    const { cx, cy, value } = props;
    if (!value) return null;
    return <circle cx={cx} cy={cy} r={3} fill={color} stroke="#ffffff" strokeWidth={1} />;
  };

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const item = payload[0].payload;
      return (
        <div className="bg-surface-container-lowest border border-outline-variant p-3 rounded-lg shadow-md font-body-sm">
          <p className="font-semibold text-on-surface mb-2">{item.fullName || label}</p>
          {payload.map((entry: any, index: number) => (
            <p key={index} style={{ color: entry.color }} className="flex justify-between gap-4">
              <span>{entry.name === 'Income' ? 'Pemasukan' : 'Pengeluaran'}:</span>
              <span className="font-medium">{formatRp(entry.value)}</span>
            </p>
          ))}
        </div>
      );
    }
    return null;
  };

  return (
    <div className="col-span-1 md:col-span-8 bg-surface-container-lowest border border-surface-variant rounded-xl p-6 flex flex-col h-full min-h-[350px]">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <h3 className="font-headline-md text-headline-md text-on-surface">Cash Flow</h3>
        <div className="flex flex-wrap items-center gap-2">
          {isCustom && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Tanggal mulai"
                className="bg-surface-container-low text-on-surface text-[12px] border border-outline-variant rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-secondary/50"
              />
              <span className="text-on-surface-variant text-xs">–</span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label="Tanggal akhir"
                className="bg-surface-container-low text-on-surface text-[12px] border border-outline-variant rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-secondary/50"
              />
            </div>
          )}
          <select 
            value={range}
            onChange={(e) => setRange(e.target.value as any)}
            className="bg-surface-container-low text-on-surface text-[12px] font-medium border border-outline-variant rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-secondary/50 cursor-pointer"
          >
            <option value="this_week">Minggu Ini</option>
            <option value="this_month">Bulan Ini</option>
            <option value="this_year">Tahun Ini</option>
            <option value="last_6_months">6 Bulan Terakhir</option>
            <option value="custom">Rentang Tanggal</option>
          </select>
        </div>
      </div>

      <div className="flex-1 w-full h-full min-h-[250px]">
        {!customValid ? (
          <div className="flex h-full items-center justify-center text-on-surface-variant text-sm text-center px-4">
            Tanggal akhir harus sama atau setelah tanggal mulai.
          </div>
        ) : chartData.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartData}
              margin={{ top: 5, right: 0, left: -20, bottom: 5 }}
            >
              {/* <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" /> */}
              <XAxis 
                dataKey="name" 
                axisLine={false} 
                tickLine={false} 
                tick={{ fontSize: 11, fill: '#64748b' }} 
                dy={10}
              />
              <YAxis 
                yAxisId="income"
                axisLine={false} 
                tickLine={false} 
                tick={{ fontSize: 11, fill: '#0284c7' }}
                tickFormatter={yAxisFormatter}
                domain={[0, 'auto']}
              />
              <YAxis 
                yAxisId="expense"
                orientation="right"
                axisLine={false} 
                tickLine={false} 
                tick={{ fontSize: 11, fill: '#f87171' }}
                tickFormatter={yAxisFormatter}
                domain={[0, 'auto']}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend 
                verticalAlign="bottom" 
                height={36} 
                iconType="circle"
                wrapperStyle={{ fontSize: '13px', paddingTop: '10px' }}
              />
              <Line 
                yAxisId="income"
                type="monotone" 
                dataKey="Income" 
                stroke="#0284c7" 
                strokeWidth={3} 
                dot={renderDot('#0284c7')}
                activeDot={{ r: 6 }} 
                isAnimationActive={false}
              />
              <Line 
                yAxisId="expense"
                type="monotone" 
                dataKey="Expenses" 
                stroke="#f87171" 
                strokeWidth={3} 
                strokeDasharray="5 5" 
                dot={renderDot('#f87171')}
                activeDot={{ r: 6 }} 
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center text-on-surface-variant text-sm">
            Loading data...
          </div>
        )}
      </div>
    </div>
  );
};

export default CashFlowChart;
