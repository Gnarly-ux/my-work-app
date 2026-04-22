import { createClient } from "@supabase/supabase-js";

const supabaseUrl = "https://khzetrawigdmzrantqij.supabase.co";
const supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtoemV0cmF3aWdkbXpyYW50cWlqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4MTU3MzgsImV4cCI6MjA5MjM5MTczOH0.JH3XUWecYA52TKZvhlnR2fEe399mzl8OQQ_pNRfScnA";

export const supabase = createClient(supabaseUrl, supabaseAnonKey);