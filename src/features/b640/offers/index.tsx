import '../interview/deals-390.css';
import '../interview/deals-390-controls.css';
import './offers-390.css';
import '../interview/deals-390-measure.css';
import '../interview/deals-390-final.css';
import { NodeStub } from '../shell/NodeStub';
import type { SectionProps } from '../sections';
import { OfferTermsScreen } from './OfferTermsScreen';
import { OffersScreen } from './OffersScreen';
import { useB640Title } from '../kit/useB640Title';

/** Вход раздела «Офферы»: O6 — сравнение и решение, O6a — условия одного оффера. */
export default function Section({ node, params }: SectionProps) {
  useB640Title('Отклики');
  switch (node.code) {
    case 'o06':
      return <OffersScreen />;
    case 'o06a':
      return <OfferTermsScreen key={params.offerId} offerId={params.offerId ?? ''} />;
    default:
      return <NodeStub node={node} />;
  }
}
