import React, { useEffect, useState } from 'react'
import styles from './style.module.css'
import { useRouter } from 'next/router'
import { authEmptyMessage } from '@/config/redux/reducer/authReducer';
import { useDispatch, useSelector } from 'react-redux';
import { getConnectionRequest, getMyConnections } from '@/config/redux/action/authAction';
import { BASE_URL } from '@/config';
import { postEmptyMessage } from '@/config/redux/reducer/postReducer';
import { teamEmptyMessage } from '@/config/redux/reducer/teamReducer';
import { useSocket } from '@/context/SocketContext';
import { PuffLoader } from 'react-spinners';

export default function DashBoardLayout({ children }) {
    const router = useRouter();
    const dispatch = useDispatch();
    const authState = useSelector((state) => state.auth);
    const postState = useSelector((state) => state.posts);
    const teamState = useSelector((state) => state.team);
    const { notifications, dismissNotification } = useSocket();
    const [active, setActive] = useState(""); 

    useEffect(() => {
        if (!authState?.message) return;
        const timer = setTimeout(() => {
            dispatch(authEmptyMessage());
        }, 3500);
        return () => clearTimeout(timer);
    }, [authState.message, dispatch]);
    useEffect(() => {
        if (!postState?.message) return;
        const timer = setTimeout(() => {
            dispatch(postEmptyMessage());
        }, 3500);
        return () => clearTimeout(timer);
    }, [postState.message, dispatch]);
    useEffect(() => {
        if (!teamState?.message) return;
        const timer = setTimeout(() => {
            dispatch(teamEmptyMessage());
        }, 3500);
        return () => clearTimeout(timer);
    }, [teamState.message, dispatch]);

    const reduxToasts = [
        authState?.message ? { id: "redux-auth", payload: authState.message, clear: () => dispatch(authEmptyMessage()) } : null,
        postState?.message ? { id: "redux-post", payload: postState.message, clear: () => dispatch(postEmptyMessage()) } : null,
        teamState?.message ? { id: "redux-team", payload: teamState.message, clear: () => dispatch(teamEmptyMessage()) } : null,
    ].filter(Boolean);
    useEffect(() => {
        if(!authState.isTokenThere && !authState.logedIn && authState.isError) {
            router.push("/login")
        }
    },[authState.isTokenThere])
    useEffect(() => {
        if(localStorage.getItem('token') === null) {
            router.push("/login")
        }
        dispatch(getConnectionRequest({ token : localStorage.getItem("token") }))
        dispatch(getMyConnections({ token : localStorage.getItem("token")} ))
        setActive(router.pathname);
    },[])
    
    return (
        <div className="main_container !mb-auto !mt-2">
             <div className= {`${styles.homeContainer} homeContainer flex justify-between items-start`}>
                <div className={`${styles.navigate} homeContainer_left rounded p-1 flex flex-col hidden md:flex justify-start items-start gap-2 w-full`}>
                    <div className='flex flex-col w-full gap-2'>
                        <p className='text-center text-xlz font-semibold w-40'>Your profile</p>
                        <div className="flex w-full p-0.5 cursor-pointer ring-2 ring-blue-400 hover:shadow-xl transition delay-100 shadow-lg gap-2 flex-col rounded-md" onClick={() => {
                            router.push("/profile")
                        }}>
                            <div className='flex flex-col'>
                                <img src={`${BASE_URL}/${authState?.user?.userId?.backgroundImage}`} alt="Background image" className='w-full h-20 rounded-lg object-cover' />
                                <img src={`${BASE_URL}/${authState?.user?.userId?.profilePicture}`} alt="User profile" className='object-cover h-16 w-16 rounded-full absolute !mt-12 !ml-2' />
                                </div>
                                    <div className='flex flex-col pt-6 gap-2 p-1'>
                                        <h1 className='font-bold'>{authState?.user?.userId?.name}</h1>
                                        <p className='line-clamp-4 text-gray-500'>{authState?.user?.bio}</p>
                                        <div className='flex px-1 items-end justify-center text-center rounded-lg bg-blue-500'>
                                            <p className='font-semibold text-white'>
                                                {authState?.user?.skills?.length} Skills
                                            </p>
                                        </div>
                                        <div className='flex px-1 items-end bg-blue-500 justify-center text-center rounded-lg'>
                                            <p className='font-semibold text-white'>
                                                {authState?.myConnections?.filter((connection) => connection.status_accepted === true ).length} Connections
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        <div className='flex p-1 ring-2 justify-center items-center w-full rounded-lg ring-blue-400 hover:ring-blue-500 hover:shadow-xl transistion hover:bg-blue-500 bg-blue-200 delay-50' onClick={() => {
                            router.push("/profile")
                        }}>
                            <button className='cursor-pointer' >View Profile</button>
                        </div>
                </div> 
                <div className="feedContainer justify-center w-full md:px-8 px-1 items-center">
                    {/* Unified Global Toast & Real-Time Notification Shower */}
                    {(reduxToasts.length > 0 || notifications.length > 0) && (
                        <div className='fixed top-5 right-4 left-4 sm:left-auto sm:w-96 z-[150] flex flex-col gap-2 pointer-events-none'>
                            {reduxToasts.map((toast) => {
                                const isErr = Boolean(toast.payload?.ErrMsg);
                                const text = toast.payload?.ErrMsg || toast.payload?.message || (typeof toast.payload === "string" ? toast.payload : "");
                                if (!text) return null;
                                return (
                                    <div
                                        key={toast.id}
                                        className={`pointer-events-auto flex items-center justify-between gap-3 bg-white border-l-4 ${isErr ? "border-l-red-500 border-red-200" : "border-l-green-500 border-green-200"} border shadow-lg rounded-xl px-4 py-3`}
                                    >
                                        <p className={`text-sm font-semibold ${isErr ? "text-red-600" : "text-green-700"}`}>
                                            {text}
                                        </p>
                                        <button
                                            type="button"
                                            className='p-1 rounded-lg bg-slate-100 hover:bg-red-100 text-slate-500 hover:text-red-500 transition cursor-pointer shrink-0'
                                            onClick={toast.clear}
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="size-4">
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                            </svg>
                                        </button>
                                    </div>
                                );
                            })}

                            {notifications.map((n) => (
                                <div
                                    key={n.id}
                                    onClick={() => {
                                        if (n.href) {
                                            dismissNotification(n.id);
                                            router.push(n.href);
                                        }
                                    }}
                                    className={`pointer-events-auto flex items-start justify-between gap-3 bg-white border-l-4 ${n.type === "success" ? "border-l-green-500" : "border-l-blue-500"} border border-slate-200 shadow-lg rounded-xl px-4 py-3 ${n.href ? "cursor-pointer hover:bg-slate-50" : ""} transition`}
                                >
                                    <div className='flex flex-col gap-0.5'>
                                        <span className='text-xs font-bold text-slate-800'>{n.title}</span>
                                        <span className='text-xs text-slate-600'>{n.message}</span>
                                    </div>
                                    <button
                                        type="button"
                                        className='p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 transition cursor-pointer shrink-0'
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            dismissNotification(n.id);
                                        }}
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="size-4">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                        </svg>
                                    </button>
                                </div>
                            ))}
                        </div>
                    )} 
                    {
                        authState.isLoading &&
                        <div className='fixed inset-0 w-screen h-screen flex justify-center items-center z-200'>
                            <PuffLoader loading = {true} color='black' size={60}/>
                        </div>
                    }
                    {
                        postState.isLoading &&
                        <div className='fixed inset-0 w-screen h-screen flex justify-center items-center z-200'>
                            <PuffLoader loading = {true} color='black' size={60}/>
                        </div>
                    }
                    {
                        teamState.isLoading &&
                        <div className='fixed inset-0 w-screen h-screen flex justify-center items-center z-200'>
                            <PuffLoader loading = {true} color='black' size={60}/>
                        </div>
                    }
                    {children}
                </div>
                <div className="extraContainer hidden w-full md:flex bg-slate-50 flex-col h-[calc(100vh-118px)]">
                    <p className='text-xs font-semibold uppercase tracking-widest text-slate-400 p-2 pb-1'>
                        Top Profiles
                    </p>
                    <div className={`${styles.modern_scrollbar} flex flex-col p-2 overflow-y-auto space-y-2`}>
                    {authState.all_profile_fetched && authState.all_users.map((profile) => {
                        return (
                            <div className='flex flex-col p-2.5 bg-white w-full cursor-pointer border border-slate-200 hover:border-blue-300 hover:shadow-md transition-all delay-50 !mt-2 rounded-xl shadow-sm gap-1.5' key={profile._id} onClick={() => { 
                                router.push(`/viewProfilePage/${profile.userId.username}`);
                            }}>
                                <div className='flex items-center gap-2.5'>
                                    <img src={`${BASE_URL}/${profile?.userId?.profilePicture}`} alt="User profile" className='h-9 w-9 rounded-full object-cover ring-2 ring-slate-100'/>
                                    <p className='font-semibold text-slate-900 text-sm'>{profile?.userId?.name}</p>
                                </div>
                                <p className='text-slate-400 text-xs line-clamp-2 pl-[46px]'>{profile?.bio}</p>
                            </div>
                        )
                    })}
                    </div>
                </div>

            </div>
            
        </div>
  )
}
