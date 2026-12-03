import { useEffect, useState } from 'react';
import { LogOut, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';
import Sidebar from './Sidebar';
import NotificationCenter from './NotificationCenter';
import OverviewSection from './dashboard/OverviewSection';
import TasksSection from './dashboard/TasksSection';
import GoalsSection from './dashboard/GoalsSection';
import NotesSection from './dashboard/NotesSection';
import FinanceSection from './dashboard/FinanceSection';
import EventsSection from './dashboard/EventsSection';
import ProfileSection from './dashboard/ProfileSection';

function Dashboard({ session }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [activeSection, setActiveSection] = useState(() => {
    const section = new URLSearchParams(window.location.search).get('section');
    return ['overview', 'tasks', 'goals', 'notes', 'finance', 'events', 'profile'].includes(section)
      ? section
      : 'overview';
  });

  useEffect(() => {
    let mounted = true;
    const userId = session.user.id;

    async function loadDashboard() {
      setLoading(true);
      setError('');

      const [profileRes, tasksRes, goalsRes, notesRes, financesRes, eventsRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('user_id', userId).single(),
        supabase.from('tasks').select('*').eq('user_id', userId).order('due_date', { ascending: true }),
        supabase.from('goals').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
        supabase.from('notes').select('*').eq('user_id', userId).order('updated_at', { ascending: false }),
        supabase.from('finances').select('*').eq('user_id', userId).order('transaction_date', { ascending: false }),
        supabase.from('events').select('*').eq('user_id', userId).order('start_at', { ascending: true }),
      ]);

      if (!mounted) return;

      const firstError = [profileRes, tasksRes, goalsRes, notesRes, financesRes, eventsRes]
        .find((result) => result.error && result.error.code !== 'PGRST116');

      if (firstError) {
        setError(firstError.error.message);
        setLoading(false);
        return;
      }

      setData({
        profile: profileRes.data,
        tasks: tasksRes.data || [],
        goals: goalsRes.data || [],
        notes: notesRes.data || [],
        finances: financesRes.data || [],
        events: eventsRes.data || [],
      });
      setLoading(false);
    }

    loadDashboard();

    return () => {
      mounted = false;
    };
  }, [session.user.id]);

  async function signOut() {
    await supabase.auth.signOut();
  }

  function updateGoals(goals) {
    setData((currentData) => currentData ? { ...currentData, goals } : currentData);
  }

  function updateFinances(finances) {
    setData((currentData) => currentData ? { ...currentData, finances } : currentData);
  }

  function updateNotes(notes) {
    setData((currentData) => currentData ? { ...currentData, notes } : currentData);
  }

  function updateTasks(tasks) {
    setData((currentData) => currentData ? { ...currentData, tasks } : currentData);
  }

  function updateProfile(updatedProfile) {
    setData((currentData) =>
      currentData ? { ...currentData, profile: { ...currentData.profile, ...updatedProfile } } : currentData
    );
  }

  const displayName = data?.profile?.first_name || session.user.user_metadata?.username || session.user.email;

  return (
    <main className="workspace">
      <header className="workspace-header">
        <div className="brand-mark"><Sparkles size={18} /> LifeOS</div>
        <div className="workspace-header-actions">
          {data && (
            <NotificationCenter
              tasks={data.tasks}
              events={data.events}
              userId={session.user.id}
              accessToken={session.access_token}
              onOpen={setActiveSection}
            />
          )}
          <button className="signout-button" onClick={signOut}><LogOut size={15} /> Sign out</button>
        </div>
      </header>

      {loading && <section className="workspace-content"><p className="eyebrow">Loading your dashboard...</p></section>}

      {!loading && error && (
        <section className="workspace-content">
          <p className="eyebrow">Something went wrong</p>
          <h1>Couldn't load your data.</h1>
          <p>{error}</p>
        </section>
      )}

      {!loading && !error && data && (
        <div className="workspace-shell">
          <Sidebar activeSection={activeSection} onSelect={setActiveSection} />

          <div className="workspace-main">
            {activeSection === 'overview' && <OverviewSection data={data} displayName={displayName} />}
            {activeSection === 'tasks' && (
              <TasksSection
                tasks={data.tasks}
                userId={session.user.id}
                onTasksChange={updateTasks}
              />
            )}
            {activeSection === 'goals' && (
              <GoalsSection
                goals={data.goals}
                userId={session.user.id}
                onGoalsChange={updateGoals}
              />
            )}
            {activeSection === 'notes' && <NotesSection notes={data.notes} userId={session.user.id} onNotesChange={updateNotes} />}
            {activeSection === 'finance' && (
              <FinanceSection
                finances={data.finances}
                userId={session.user.id}
                onFinancesChange={updateFinances}
              />
            )}
            {activeSection === 'events' && <EventsSection events={data.events} />}
            {activeSection === 'profile' && (
              <ProfileSection
                profile={data.profile}
                email={session.user.email}
                userId={session.user.id}
                onProfileUpdate={updateProfile}
              />
            )}
          </div>
        </div>
      )}
    </main>
  );
}

export default Dashboard;
