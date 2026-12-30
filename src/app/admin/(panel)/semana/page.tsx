import Link from 'next/link';
import {adminData} from '@/lib/admin';
import {isDemo} from '@/lib/data';
import ContentList from '@/components/admin/ContentList';
export default async function Page(){const data=await adminData();return <><header className="admin-page-head"><h1>Semana</h1><Link className="button primary" href="/admin/semana/new">Nueva selección</Link></header><ContentList items={data.picks} kind="semana" demo={isDemo()}/></>;}