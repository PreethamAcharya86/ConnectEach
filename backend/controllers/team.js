import Team from "../models/groupModel.js";
import User from "../models/userModel.js";
import { findUserByToken } from "../utils/sessionManager.js";
import { emitToTeam, emitToUser } from "../utils/socketServer.js";
import { sendDailyTeamMessageEmailIfFirst } from "../utils/emailService.js";

export const createTeam = async(req,res) => {
    const { token, teamName } = req.body;
    if(!token || !teamName) {
        return res.status(400).json({ ErrMsg: "Some parameters are missing" });
    }
    try {
        const user = await findUserByToken(token);
        if(!user) {
            return res.status(404).json({ ErrMsg: "User not found!"});
        }
        const newTeam = new Team({
            teamName : teamName,
            createdBy : user._id
        })
        if(req.file) {
            newTeam.teamPitcure = req.file.filename;
        }
        await newTeam.save();
        res.status(200).json({ message: "Team Created Successfully"})
    }catch(error) {
        res.status(500).json({ msg: error.message });
    }
}
export const postChat = async(req,res) => {
    const{ token, teamId, body } = req.body;
    try {
        const user = await findUserByToken(token);
        if(!user) {
            return res.status(404).json({ msg: "User not found!"});
        }
        const team = await Team.findOne({ _id: teamId })
            .populate("createdBy", "name email")
            .populate("members", "name email");
        if(!team) {
            return res.status(404).json({ ErrMsg: "Team not found!"});
        }
        team.chat.push({
            body: body,
            chatBy : user._id
        })
        await team.save()
        const savedChat = team.chat[team.chat.length - 1];
        const populatedChat = {
            _id: savedChat._id,
            body: savedChat.body,
            createdAt: savedChat.createdAt,
            chatBy: {
                _id: user._id,
                name: user.name,
                username: user.username,
                profilePicture: user.profilePicture,
            },
        };
        emitToTeam(teamId, "team:new_message", {
            teamId: String(teamId),
            message: populatedChat,
        });
        emitToTeam(teamId, "team:activity", {
            teamId: String(teamId),
            type: "message",
            actorName: user.name,
            summary: `${user.name} sent a message`,
            timestamp: new Date().toISOString(),
        });
        sendDailyTeamMessageEmailIfFirst({
            team,
            sender: user,
            messageBody: body,
        }).catch(() => {});
        return res.status(200).json({ msg: "Chat added successfully"});
    }catch(error) {
        res.status(500).json({ message: error });
    }
}
export const deleteChat = async(req,res) => {
    const {token, teamId, chatId} = req.body;
    try {
        const user = await findUserByToken(token);
        if(!user) {
            return res.status(404).json({ ErrMsg : "user not found!" })
        }
        const team = await Team.findOne({ _id: teamId })
            .populate("createdBy", "name email")
            .populate("members", "name email");
        if(!team) {
            return res.status(404).json({ ErrMsg: "Team not found!"});
        }
        await Team.findByIdAndUpdate(teamId, { $pull :{ chat :{ _id : chatId }}});
        emitToTeam(teamId, "team:message_deleted", {
            teamId: String(teamId),
            chatId: String(chatId),
        });
        emitToTeam(teamId, "team:activity", {
            teamId: String(teamId),
            type: "message_deleted",
            actorName: user.name,
            summary: `${user.name} deleted a message`,
            timestamp: new Date().toISOString(),
        });
        return res.status(200).json({ message: "Chat deleted successfully"});
    }catch(error) {
        return res.status(500).json({ msg: error });
    }
    
}

export const getChat = async(req,res) =>{
    const { teamId } = req.query;
    const team = await Team.findOne({ _id: teamId }).populate({
        path : "chat",
        populate : {
            path : "chatBy",
        }
    });
    if(!team) {
        return res.status(404).json({ ErrMsg: "Team not found!"});
    }
    return res.json(team.chat)
}

export const deleteTeam = async(req,res) => {
    const {token, teamId} = req.body;
    if(!token || !teamId) {
        return res.status(400).json({ ErrMsg: "Some parameters are missing" });
    }
    try{
        const user = await findUserByToken(token);
        if(!user) {
            return res.status(404).json({ ErrMsg : "user not found!" })
        }
        const team = await Team.findOne({ _id: teamId })
            .populate("createdBy", "name email")
            .populate("members", "name email");
        if(!team) {
            return res.status(404).json({ ErrMsg: "Team not found!"});
        }
        if(user._id.toString() !== team.createdBy.toString()) {
            return res.status(500).json({ ErrMsg: "You are not the creator of these group" });
        }
        await Team.deleteOne({ _id: teamId});
        emitToTeam(teamId, "team:deleted", { teamId: String(teamId) });
        return res.status(200).json({ message: "Team deleted successfully"});
    }catch(error) {
        return res.status(500).json({ ErrMsg: error });
    }
}
export const getMyTeam = async(req,res) => {
    const { token } = req.query;
    try {
        const user = await findUserByToken(token);
        if(!user) {
            return res.status(404).json({ msg : "user not found!" });
        }
        const teams = await Team.find({ 
            $or : [
                { createdBy : user._id },
                { members : user._id }
            ]
        }).populate("members")
        if(teams.length == 0) {
            return res.status(200).json([]);
        }
        return res.status(200).json(teams);
    } catch(error) {
        return res.status(500).json({ msg: error });
    }
}

export const getTeam = async(req,res) => {
    const { teamId } = req.query;
    try {
        const teamData = await Team.findOne({ _id: teamId }).populate("createdBy members")
        return res.json({ teamData });
    }catch(error) {
        return res.status(500).json({msg: error.message});
    }
}


export const addTeamMembers = async(req,res) => {
    const {token, teamId,  members } = req.body;
    if (!token || !teamId || !members) {
        return res.status(400).json({ ErrMsg: "Some parameters are missing" });
    }
    try {
        const user = await findUserByToken(token);
        if(!user) {
            return res.status(404).json({ ErrMsg : "user not found!" });
        }
        const team = await Team.findOne({ _id: teamId });
        if(!team) {
            return res.status(404).json({ ErrMsg: "Team not found!"});
        }
        if (team.createdBy.toString() !== user._id.toString()) {
            return res.status(403).json({ ErrMsg: "Only team admin can add members!" });
        }
        await Team.findByIdAndUpdate(
            teamId,
            {
                $addToSet: { members: { $each: members } },
            },
            { new: true }
        );
        emitToTeam(teamId, "team:members_updated", { teamId: String(teamId) });
        emitToTeam(teamId, "team:activity", {
            teamId: String(teamId),
            type: "members_added",
            actorName: user.name,
            summary: `${user.name} added ${members.length} member(s) to ${team.teamName}`,
            timestamp: new Date().toISOString(),
        });
        members.forEach((memberId) => {
            emitToUser(memberId, "notification:new", {
                id: `team-add-${teamId}-${Date.now()}`,
                type: "info",
                title: "Added to Team",
                message: `${user.name} added you to ${team.teamName}`,
                href: `/team/${teamId}`,
            });
        });
        return res.status(200).json({ message: "Members added successfully!" });
    }catch(error) {
        return res.status(500).json({message: error.message});
    }
}
export const removeTeamMember = async(req,res) => {
    const { token, teamId, memberId } = req.body;
    if(!token || !teamId) {
        return res.status(400).json({ ErrMsg: "Some parameters are missing" });
    }
    try{
        const user = await findUserByToken(token);
        if(!user) {
            return res.status(404).json({ ErrMsg : "user not found!" })
        }
        const team = await Team.findOne({ _id: teamId })
            .populate("createdBy", "name email")
            .populate("members", "name email");
        if(!team) {
            return res.status(404).json({ ErrMsg: "Team not found!"});
        }
        const isAdmin = user._id.toString() === team.createdBy.toString();
        const isTeamMember = team.members.some((id) => 
            id.toString() === user._id.toString()
        );
        if( !isAdmin && !isTeamMember) {
            return res.status(500).json({ ErrMsg: "You are not allowed to remove members" });
        }
        team.members = team.members.filter(
            (id) => id.toString() !== memberId.toString()
        );
        await team.save();
        emitToTeam(teamId, "team:members_updated", {
            teamId: String(teamId),
            removedMemberId: String(memberId),
        });
        emitToTeam(teamId, "team:activity", {
            teamId: String(teamId),
            type: "member_removed",
            actorName: user.name,
            summary: `${user.name} updated team members`,
            timestamp: new Date().toISOString(),
        });
        return res.status(200).json({ message: "Member removed successfully"});
    }catch(error) {
        return res.status(500).json({ message: error });
    }
}