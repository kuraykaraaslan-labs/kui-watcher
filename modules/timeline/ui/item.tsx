'use client';

import { faArrowsRotate, faCheck, faCloudArrowUp, faFileLines, faKey, faRightToBracket, faTriangleExclamation, faUserCheck, type IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { Badge, type TimelineItem } from '@kuraykaraaslan/kui-react/ui';
import Link from 'next/link';
import type { TimelineKind, TimelineRow } from '../timeline.types';

const LOOKS: Record<TimelineKind, { name: string; tone: NonNullable<TimelineItem['tone']>; icon: IconDefinition }> = {
  DOWN: { name: 'Failed', tone: 'error', icon: faTriangleExclamation }, UP: { name: 'Well again', tone: 'success', icon: faCheck }, DEPLOYMENT: { name: 'Deployment', tone: 'info', icon: faCloudArrowUp }, RESTART: { name: 'Restart', tone: 'warning', icon: faArrowsRotate },
  LOGIN: { name: 'Login', tone: 'default', icon: faRightToBracket }, ROOT: { name: 'Root rights', tone: 'default', icon: faKey }, AGREED: { name: 'Agreed', tone: 'default', icon: faUserCheck }, PAGE: { name: 'Page', tone: 'info', icon: faFileLines },
};

/** Words of strangers: always as text. */
export const itemOf = ({ id, at, kind, place, text, href, isNew, isNear = false }: TimelineRow & { isNear?: boolean }): TimelineItem => ({
  id, at, tone: LOOKS[kind].tone, icon: <FontAwesomeIcon icon={LOOKS[kind].icon} className="h-3.5 w-3.5" />,
  title: href ? <Link href={href} className="break-words underline-offset-2 hover:underline">{place}</Link> : <span className="break-words">{place}</span>,
  body: <span className="break-words">{text}</span>,
  meta: <span className="flex flex-wrap gap-1">{isNear && <Badge variant="warning">Same place</Badge>}{isNew && <Badge variant="warning">New</Badge>}<Badge>{LOOKS[kind].name}</Badge></span>,
});
