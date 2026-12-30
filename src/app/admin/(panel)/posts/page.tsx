import {adminData} from '@/lib/admin';
import {isDemo} from '@/lib/data';
import ContentList from '@/components/admin/ContentList';
export default async function Page(){const data=await adminData();return <><header className="admin-page-head"><h1>Publicaciones</h1></header><ContentList items={data.posts} kind="posts" demo={isDemo()}/></>;}