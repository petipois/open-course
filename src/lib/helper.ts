
import { getCourse, studentExists, studentHasPaid, addStudent } from "@/lib/appwrite";
const INSTRUCTOR_EMAIL = (import.meta.env.INSTRUCTOR_EMAIL ?? "").trim().toLowerCase();

type ClerkUserLike = {
    primaryEmailAddress?: { emailAddress: string } | null;
    emailAddresses: { emailAddress: string }[];
};

/** The user's primary email (falls back to their first one), or "" if they have none. */
export function getUserEmail(user: ClerkUserLike): string {
    return user.primaryEmailAddress?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? "";
}

/** Email comparison is case-insensitive; an unset INSTRUCTOR_EMAIL matches nobody. */
export async function instructorCheck(email: string) {
    return INSTRUCTOR_EMAIL !== "" && email.trim().toLowerCase() === INSTRUCTOR_EMAIL;
}

export async function courseExists() {
    const course = await getCourse();
    if (course)
        return true
    else
        return false;
}

export async function showCourseDetails() {
    const course = await getCourse();
    return course;
}

export async function studentIsInDB(userID: any) {
    const alreadyStudent = await studentExists(userID);
    return alreadyStudent;
}
export async function hasStudentPaid(userID: any) {
    const result = await studentHasPaid(userID)
    return result
}

type ClerkUserForStudent = ClerkUserLike & {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    username?: string | null;
};

/** Creates the student row for this user if it doesn't exist yet. */
export async function ensureStudent(user: ClerkUserForStudent, courseID: string) {
    if (await studentExists(user.id)) return;
    const email = getUserEmail(user);
    const name =
        [user.firstName, user.lastName].filter(Boolean).join(" ") ||
        user.username ||
        email;
    await addStudent({ userID: user.id, name, email, courses: [courseID] });
}
