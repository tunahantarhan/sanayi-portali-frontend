// Birden fazla parseli olan firmada listeler bütün parsellerden gelir; ara katman her kayda
// `kayitParsel` ekler (10 Aralık). Tek parselli firmada alan gelmez ve etiket görünmez.
export default function ParselLabel({ parsel, className = '' }) {
  if (!parsel) return null;
  return <p className={`mt-0.5 text-xs font-medium text-gray-500 ${className}`}>Parsel {parsel}</p>;
}
