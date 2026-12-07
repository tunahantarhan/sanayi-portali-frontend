// Sayfa içi sekmeler (Faturalar, Firma Bilgilendirme, Bilgilendirmeler, Başvurular).
// Mobilde sekmeler iki sütunlu ızgarada, eşit genişlikte ve kolay dokunulur; seçili sekme marka
// rengiyle belirgindir. Geniş ekranda tek satır.
// tabs: [{ key, label, icon?, badge? }]
export default function SegmentedTabs({ tabs, value, onChange, label, className = '' }) {
  return (
    <div
      role='tablist'
      aria-label={label}
      className={`grid w-full grid-cols-2 gap-1 rounded-xl bg-gray-200/70 p-1 sm:flex sm:w-fit sm:flex-wrap ${className}`}
    >
      {tabs.map((tab) => {
        const selected = tab.key === value;
        const Icon = tab.icon;
        return (
          <button
            key={tab.key}
            type='button'
            role='tab'
            aria-selected={selected}
            onClick={() => onChange(tab.key)}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-center text-sm font-medium leading-tight transition-all duration-200 active:scale-95 sm:min-w-[130px] sm:px-4 ${
              selected
                ? 'bg-white text-brand shadow-sm ring-1 ring-brand/30'
                : 'text-gray-600 hover:bg-white/60 hover:text-gray-800'
            }`}
          >
            {Icon && <Icon className='h-4 w-4 shrink-0' />}
            <span>{tab.label}</span>
            {tab.badge}
          </button>
        );
      })}
    </div>
  );
}
